/**
 * Documentation integrity contract.
 *
 * 1. Relative Markdown links in current-facing docs resolve to real files.
 * 2. The version quoted in README matches the shipped manifest version.
 * 3. Current-facing docs never advertise vault-wide enumeration. The plugin is
 *    metadata-cache driven, and full-vault scanning is both a Community-review
 *    finding and a performance hazard — the docs must not promise it.
 */
import { describe, expect, test } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

/** Docs that describe current behaviour. Historical files are exempt. */
const CURRENT_DOCS = ['README.md'];

/** Pick up docs/ later additions without failing before the folder exists. */
function discoverDocs(): string[] {
  const docs = [...CURRENT_DOCS];
  const docsDir = path.join(root, 'docs');
  if (!fs.existsSync(docsDir)) return docs;
  for (const entry of fs.readdirSync(docsDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) docs.push(path.join('docs', entry.name));
  }
  return docs;
}

/**
 * Strip fenced code blocks and inline code spans before looking for links.
 * Documentation legitimately shows image syntax inside code — for example
 * `![](diagram.png)` as an illustration — and those are not real links.
 */
function stripCode(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
}

function extractRelativeLinks(markdown: string): string[] {
  const links: string[] = [];
  for (const match of stripCode(markdown).matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0].trim();
    if (!target) continue; // pure in-page anchor
    if (/^(https?:|mailto:)/i.test(target)) continue;
    links.push(target);
  }
  return links;
}

describe('relative Markdown links resolve', () => {
  const docs = discoverDocs().filter((d) => d.endsWith('.md'));

  test.each(docs)('%s', (doc) => {
    const dir = path.dirname(doc);
    const broken: string[] = [];
    for (const link of extractRelativeLinks(read(doc))) {
      if (!fs.existsSync(path.join(root, dir, link))) broken.push(link);
    }
    expect({ doc, broken }).toEqual({ doc, broken: [] });
  });
});

describe('version consistency in docs', () => {
  test('README quotes the manifest version', () => {
    const manifest = JSON.parse(read('manifest.json')) as { version: string };
    expect(read('README.md')).toContain(manifest.version);
  });
});

describe('docs never advertise vault-wide enumeration', () => {
  // Built from fragments so this file does not match its own scan rules.
  const ENUMERATION_API = ['get' + 'MarkdownFiles', 'get' + 'Files'];

  test.each(discoverDocs())('%s', (doc) => {
    const content = stripCode(read(doc));
    for (const api of ENUMERATION_API) {
      expect({ doc, api, hit: content.includes(api) }).toEqual({ doc, api, hit: false });
    }
  });
});

describe('README stays render-safe for the community directory', () => {
  test('no bare image syntax outside fenced code blocks', () => {
    // community.obsidian.md renders ![alt](src) even inside inline code spans,
    // so documentation examples must live in fenced blocks only.
    const withoutFences = read('README.md').replace(/```[\s\S]*?```/g, '');
    const bare = [...withoutFences.matchAll(/!\[[^\]]*\]\([^)]*\)/g)].map((m) => m[0]);
    // Shields.io badges are intentional, resolvable images; anything else is not.
    const unexpected = bare.filter((ref) => !ref.includes('img.shields.io'));
    expect(unexpected).toEqual([]);
  });
});
