import { browser, expect } from '@wdio/globals';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FileSystemAdapter } from 'obsidian';

const fixture = path.resolve(__dirname, '../vault-minimal');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=';

describe('Clipboard image paste routing', function () {
  before(async function () {
    await browser.reloadObsidian({ vault: fixture });
  });

  for (const [name, folders, target] of [
    ['images next to the receiving note', ['images'], 'images/'],
    ['assets priority when both folders exist', ['assets', 'images'], 'assets/'],
    ['note folder when no attachment subfolder exists', [], ''],
  ] as const) {
    it(`saves to ${name} even when a root note is globally active`, async function () {
      const result = await browser.executeObsidian(async ({ app, obsidian }, siblingNames, imageData, caseName) => {
        const parent = `projects/${caseName}`;
        await app.vault.createFolder(parent);
        for (const name of siblingNames) await app.vault.createFolder(`${parent}/${name}`);
        const note = await app.vault.create(`${parent}/Create a New Project SIINT.md`, '');
        const root = app.vault.getFileByPath('paste-root.md') ?? await app.vault.create('paste-root.md', '');
        await app.workspace.getLeaf().openFile(root);
        const activePath = app.workspace.getActiveFile()?.path;

        const bytes = Uint8Array.from(atob(imageData), c => c.charCodeAt(0));
        const clipboard = new DataTransfer();
        clipboard.items.add(new File([bytes], 'clipboard.png', { type: 'image/png' }));
        const event = new ClipboardEvent('paste', { clipboardData: clipboard, cancelable: true });

        // Dispatch through the real workspace event to the loaded plugin. The
        // receiving note differs from the active file, as with an embedded editor.
        let timer: number;
        const link = await new Promise<string>((resolve, reject) => {
          timer = window.setTimeout(() => reject(new Error('Paste handler did not insert an image')), 10000);
          app.workspace.trigger('editor-paste', event, { replaceSelection: resolve }, { file: note });
        }).finally(() => window.clearTimeout(timer));
        return {
          link,
          activePath,
          prevented: event.defaultPrevented,
          vaultPath: (app.vault.adapter as FileSystemAdapter).getBasePath(),
          parent,
        };
      }, [...folders], png, name.replace(/ /g, '-'));

      expect(result.activePath).toBe('paste-root.md');
      expect(result.prevented).toBe(true);
      const written = decodeURI(result.link.slice(4, -1)).replace(/^\//, '');
      expect(path.posix.dirname(written)).toBe(`${result.parent}/${target}`.replace(/\/$/, ''));
      expect(fs.readFileSync(path.join(result.vaultPath, written))).toEqual(Buffer.from(png, 'base64'));
      expect(fs.readdirSync(result.vaultPath).filter(name => name.startsWith('Pasted image '))).toEqual([]);
    });
  }
});
