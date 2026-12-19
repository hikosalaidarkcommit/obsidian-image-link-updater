/**
 * Plugin identity contract.
 *
 * Locks the public identity used for Obsidian Community Plugin submission and
 * for every downstream artifact: a release must be impossible to ship with a
 * renamed plugin, a dropped minimum Obsidian version, or a command id that no
 * longer matches what the docs and E2E suite reference.
 */
import { describe, expect, test } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const SEMVER = /^\d+\.\d+\.\d+$/;

describe('manifest identity', () => {
  const manifest = JSON.parse(read('manifest.json')) as Record<string, unknown>;

  test('id is stable and slug-safe', () => {
    expect(manifest.id).toBe('image-link-updater');
    expect(manifest.id).toMatch(/^[a-z0-9-]+$/);
    expect(manifest.id).not.toMatch(/obsidian/i);
  });

  test('name is Image Link Updater', () => {
    expect(manifest.name).toBe('Image Link Updater');
  });

  test('version and minAppVersion are semver', () => {
    expect(SEMVER.test(manifest.version as string)).toBe(true);
    expect(SEMVER.test(manifest.minAppVersion as string)).toBe(true);
  });

  test('plugin declares itself desktop-only', () => {
    expect(manifest.isDesktopOnly).toBe(true);
  });
});

describe('version agreement across identity files', () => {
  test('manifest, package.json and versions.json agree', () => {
    const manifest = JSON.parse(read('manifest.json')) as {
      version: string;
      minAppVersion: string;
    };
    const pkg = JSON.parse(read('package.json')) as { version: string };
    const versions = JSON.parse(read('versions.json')) as Record<string, string>;

    expect(pkg.version).toBe(manifest.version);
    expect(versions[manifest.version]).toBe(manifest.minAppVersion);
  });
});

describe('command identity', () => {
  const mainSrc = read('main.ts');

  test('normalize-image-links command is registered', () => {
    expect(mainSrc).toContain("id: 'normalize-image-links'");
    expect(mainSrc).toContain("name: 'Normalize image links in current note'");
  });

  test('command id matches the id referenced by the E2E suite', () => {
    // E2E executes "image-link-updater:normalize-image-links" by fully
    // qualified id; a mismatch here would silently disable the E2E scenario.
    const manifest = JSON.parse(read('manifest.json')) as { id: string };
    expect(mainSrc).toContain("id: 'normalize-image-links'");
    expect(`${manifest.id}:normalize-image-links`).toBe(
      'image-link-updater:normalize-image-links'
    );
  });
});

describe('no stale identity strings in active source', () => {
  const SOURCE_FILES = ['main.ts', 'README.md', 'manifest.json'];

  const STALE_STRINGS = [
    // Pre-rebrand H1 that the SEO/GEO rewrite removed.
    'Image Link Updater (Obsidian Plugin)',
    // Retired package slug.
    'obsidian-image-link-updater/',
  ];

  test.each(SOURCE_FILES)('%s carries no stale identity string', (file) => {
    const content = read(file);
    for (const stale of STALE_STRINGS) {
      expect({ file, stale, hit: content.includes(stale) }).toEqual({
        file,
        stale,
        hit: false,
      });
    }
  });

  test('README title is the plain plugin name', () => {
    const h1 = read('README.md').split('\n').find((line) => line.startsWith('# '));
    expect(h1).toBe('# Image Link Updater');
  });
});
