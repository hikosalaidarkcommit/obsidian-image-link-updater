/**
 * No-suppression contract.
 *
 * The Obsidian Community review rejects plugins that silence the type system or
 * the linter instead of fixing the finding. This locks the shipped source to
 * zero suppressions: no lint disables, no type-check escapes, no double
 * assertions. A regression here means a review failure or an unsafe cast hiding
 * a real bug, so it must fail the build rather than be noticed at submission.
 *
 * SELF-EXCLUSION: this file necessarily names the banned constructs. It lives
 * in tests/contracts/, outside the scanned set (`src/**`, `main.ts`, `e2e/**`),
 * and every pattern is assembled from fragments so the file would not match
 * even if it were scanned. Both belts are intentional: the scan scope keeps the
 * contract honest, the fragments keep it safe to read.
 */
import { describe, expect, test } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../..');

/** Scanned roots. tests/ is deliberately excluded: mocks may need casts. */
const SCAN_DIRS = ['src', 'e2e'];
const EXTRA_FILES = ['main.ts'];

function collectSources(): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    const abs = path.join(root, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const childRel = path.join(rel, entry.name);
      if (entry.isDirectory()) walk(childRel);
      else if (/\.(ts|mts|js|mjs)$/.test(entry.name)) out.push(childRel);
    }
  };
  for (const dir of SCAN_DIRS) {
    if (fs.existsSync(path.join(root, dir))) walk(dir);
  }
  for (const file of EXTRA_FILES) {
    if (fs.existsSync(path.join(root, file))) out.push(file);
  }
  return out.sort();
}

/**
 * Banned constructs, assembled from fragments so this file's own source never
 * contains the literal token it prohibits.
 */
const BANNED: { label: string; pattern: RegExp }[] = [
  {
    label: 'eslint-disable',
    pattern: new RegExp('eslint' + '-disable'),
  },
  {
    label: '@ts-ignore',
    pattern: new RegExp('@ts' + '-ignore'),
  },
  {
    label: '@ts-expect-error',
    pattern: new RegExp('@ts' + '-expect-error'),
  },
  {
    label: '@ts-nocheck',
    pattern: new RegExp('@ts' + '-nocheck'),
  },
  {
    label: 'as any',
    pattern: new RegExp('\\bas' + '\\s+any\\b'),
  },
  {
    label: 'as unknown as',
    pattern: new RegExp('\\bas' + '\\s+unknown\\s+' + 'as\\b'),
  },
];

describe('suppression contract', () => {
  const files = collectSources();

  test('the scan actually covers the shipped source', () => {
    // A silently empty file list would make every assertion below vacuous.
    expect(files).toContain('main.ts');
    expect(files.some((f) => f.startsWith('src/'))).toBe(true);
    expect(files.some((f) => f.startsWith('e2e/'))).toBe(true);
  });

  test.each(BANNED)('no "$label" in src/, main.ts or e2e/', ({ pattern }) => {
    const hits: { file: string; line: number }[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (pattern.test(line)) hits.push({ file, line: index + 1 });
      });
    }
    expect(hits).toEqual([]);
  });
});
