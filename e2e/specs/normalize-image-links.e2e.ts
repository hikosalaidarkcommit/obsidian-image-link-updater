/**
 * E2E tests for the `image-link-updater:normalize-image-links` command.
 *
 * Real-world case: the same image name exists both at the vault root and under
 * `IDC/images/`, and the note's bare-filename link still resolves (to the wrong
 * copy), so the automatic rename/create handlers never repair it. The command
 * rewrites the active note's image embeds to a vault-root absolute path,
 * preferring the note's sibling folder (then assets/images, resolved target,
 * vault root).
 *
 * SAFETY: only the sandbox copy managed by wdio-obsidian-service is touched.
 */

import { browser } from "@wdio/globals";
import { FileSystemAdapter } from "obsidian";
import type { App } from "obsidian";
import { setTimeout as delay } from "node:timers/promises";
import * as fs from "fs";
import * as path from "path";

/**
 * `App.commands` exists at runtime but is absent from the published obsidian
 * typings, so it is reached through a narrow structural extension of `App`
 * rather than a double assertion: one downcast to a declared subtype, which
 * keeps the type checker in charge of the shape.
 */
interface AppWithCommands extends App {
  commands: { executeCommandById(id: string): Promise<unknown> };
}

const FIXTURE_VAULT = path.resolve(__dirname, "../vault-minimal");

const IMAGE_NAME = "confluence-329746840-7f7aa3891dea.png";
const NOTE_PATH = "IDC/2026-12-28 Taipei Data Center migration.md";
const ROOT_IMAGE_PATH = IMAGE_NAME;
const NESTED_IMAGE_PATH = `IDC/images/${IMAGE_NAME}`;
const NESTED_IMAGE_DIR = "IDC/images";

const NOTE_CONTENT = [
  "# 2026-12-28 Taipei Data Center migration",
  "",
  `![[${IMAGE_NAME}]]`,
  "",
  `![](${IMAGE_NAME})`,
  "",
  "![[meeting-notes.md]]",
  "",
  "![](https://example.com/diagram.png)",
  "",
].join("\n");

async function getCurrentVaultPath(): Promise<string> {
  return browser.executeObsidian(
    ({ app }) => (app.vault.adapter as FileSystemAdapter).getBasePath()
  );
}

/** Create the ambiguous fixture (same image at vault root and in IDC/images/). */
async function buildAmbiguousFixture(): Promise<void> {
  await browser.executeObsidian(async ({ app }, imageName, folder, notePath, noteContent) => {
    const bytes = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwgDAQAB2m2zJwAAAABJRU5ErkJggg=="),
      (c) => c.charCodeAt(0)
    );
    const rootBuf = bytes.buffer;
    const nestedBuf = bytes.slice().buffer;

    // Root copy first, then the nested copy the note should point at.
    await app.vault.createBinary(imageName, rootBuf);
    await app.vault.createFolder("IDC").catch(() => {});
    await app.vault.createFolder(folder).catch(() => {});
    await app.vault.createBinary(`${folder}/${imageName}`, nestedBuf);

    // A non-image embed target so we can assert it is left alone.
    await app.vault.create("meeting-notes.md", "# meeting notes\n");

    const note = await app.vault.create(notePath, noteContent);
    await app.workspace.getLeaf(false).openFile(note);
  }, IMAGE_NAME, NESTED_IMAGE_DIR, NOTE_PATH, NOTE_CONTENT);

  // The command reads embeds from the metadata cache of the ACTIVE markdown view.
  await browser.waitUntil(
    async () =>
      browser.executeObsidian(
        ({ app }, notePath) => {
          const note = app.vault.getFileByPath(notePath);
          const active = app.workspace.getActiveFile();
          const cache = note ? app.metadataCache.getFileCache(note) : null;
          // 3 embeds: wiki image, markdown image, markdown note embed.
          // The external image URL is not tracked as an embed by Obsidian.
          return !!note && active?.path === notePath && (cache?.embeds?.length ?? 0) >= 3;
        },
        NOTE_PATH
      ),
    { timeout: 60000, timeoutMsg: "metadata cache never indexed the fixture note" }
  );
}

/** Fire the command (its callback is fire-and-forget) and wait for work to settle. */
async function executeNormalize(): Promise<void> {
  await browser.executeObsidian(async ({ app }) => {
    const commands = (app as AppWithCommands).commands;
    await commands.executeCommandById("image-link-updater:normalize-image-links");
  });
  await delay(2000);
}

describe("Scenario 9 – normalize-image-links resolves the duplicate-name ambiguity", function () {
  let vaultPath: string;

  before(async function () {
    await browser.reloadObsidian({ vault: FIXTURE_VAULT });
    vaultPath = await getCurrentVaultPath();
    await buildAmbiguousFixture();
  });

  it("rewrites bare links to the /IDC/images absolute path and leaves non-image/external embeds alone", async function () {
    const before = fs.readFileSync(path.join(vaultPath, NOTE_PATH), "utf8");
    expect(before).toContain(`![[${IMAGE_NAME}]]`);
    expect(before).toContain(`![](${IMAGE_NAME})`);

    const rootImageBefore = fs.readFileSync(path.join(vaultPath, ROOT_IMAGE_PATH));
    const nestedImageBefore = fs.readFileSync(path.join(vaultPath, NESTED_IMAGE_PATH));

    await executeNormalize();

    const after = fs.readFileSync(path.join(vaultPath, NOTE_PATH), "utf8");

    // Both bare image links become the vault-root absolute path to IDC/images/.
    expect(after).toContain(`![[/IDC/images/${IMAGE_NAME}]]`);
    expect(after).toContain(`![](/IDC/images/${IMAGE_NAME})`);
    expect(after).not.toContain(`![[${IMAGE_NAME}]]`);
    expect(after).not.toContain(`![](${IMAGE_NAME})`);

    // Non-image embeds and external URLs are untouched.
    expect(after).toContain("![[meeting-notes.md]]");
    expect(after).toContain("![](https://example.com/diagram.png)");

    // Neither image file was moved or altered.
    expect(fs.existsSync(path.join(vaultPath, ROOT_IMAGE_PATH))).toBe(true);
    expect(fs.existsSync(path.join(vaultPath, NESTED_IMAGE_PATH))).toBe(true);
    expect(fs.readFileSync(path.join(vaultPath, ROOT_IMAGE_PATH))).toEqual(rootImageBefore);
    expect(fs.readFileSync(path.join(vaultPath, NESTED_IMAGE_PATH))).toEqual(nestedImageBefore);
  });

  it("is idempotent: a second run produces no further change", async function () {
    const afterFirst = fs.readFileSync(path.join(vaultPath, NOTE_PATH));

    await executeNormalize();

    const afterSecond = fs.readFileSync(path.join(vaultPath, NOTE_PATH));
    expect(afterSecond.equals(afterFirst)).toBe(true);
  });
});
