import { describe, it, expect } from 'vitest';
import {
  resolveNormalizeTarget,
  rewriteRefPath,
  extractRefPath,
  isImageExtension,
  isImageFileName,
  isExternalRefPath,
} from '../src/utils';
import type { NormalizeTargetParams } from '../src/utils';

/**
 * Build resolveNormalizeTarget params where only the listed vault paths exist.
 */
function params(
  overrides: Partial<NormalizeTargetParams> & { existing: string[] }
): NormalizeTargetParams {
  const { existing, ...rest } = overrides;
  return {
    fileName: 'img.png',
    notePath: 'IDC/2026-12-28 Taipei Data Center migration.md',
    smartFolderNames: ['assets', 'images'],
    resolvedDestPath: null,
    exists: (p: string) => existing.includes(p),
    ...rest,
  };
}

describe('resolveNormalizeTarget — priority order', () => {
  it('prefers the note own folder when the image lives there', () => {
    const target = resolveNormalizeTarget(
      params({ fileName: 'img.png', existing: ['IDC/img.png', 'IDC/images/img.png'] })
    );
    expect(target).toBe('IDC/img.png');
  });

  it('falls back to the first existing smart folder (assets) when the note folder has no copy', () => {
    const target = resolveNormalizeTarget(
      params({ existing: ['IDC/assets/img.png', 'IDC/images/img.png'] })
    );
    expect(target).toBe('IDC/assets/img.png');
  });

  it('falls back to images when assets does not exist as a sibling', () => {
    const target = resolveNormalizeTarget(params({ existing: ['IDC/images/img.png'] }));
    expect(target).toBe('IDC/images/img.png');
  });

  it('honors a custom smart folder order', () => {
    const target = resolveNormalizeTarget(
      params({
        smartFolderNames: ['pics', 'media'],
        existing: ['IDC/media/img.png', 'IDC/pics/img.png'],
      })
    );
    expect(target).toBe('IDC/pics/img.png');
  });

  it('uses the currently resolved destination when no sibling candidate exists', () => {
    const target = resolveNormalizeTarget(
      params({ resolvedDestPath: 'archive/img.png', existing: ['archive/img.png'] })
    );
    expect(target).toBe('archive/img.png');
  });

  it('falls back to the vault root as the last resort', () => {
    const target = resolveNormalizeTarget(params({ existing: ['img.png'] }));
    expect(target).toBe('img.png');
  });

  it('returns null when no candidate exists so callers leave the reference untouched', () => {
    const target = resolveNormalizeTarget(params({ existing: [] }));
    expect(target).toBeNull();
  });

  it('skips non-existent higher-priority candidates rather than returning them', () => {
    const target = resolveNormalizeTarget(
      params({ existing: ['IDC/images/img.png', 'img.png'] })
    );
    expect(target).toBe('IDC/images/img.png');
  });

  it('handles a note at the vault root (no parent folder segment)', () => {
    const target = resolveNormalizeTarget(
      params({ notePath: 'root-note.md', existing: ['images/img.png'] })
    );
    expect(target).toBe('images/img.png');
  });

  it('repairs the real-world case: stray copy at root, canonical copy in images/', () => {
    const target = resolveNormalizeTarget(
      params({
        fileName: 'confluence-329746840-7f7aa3891dea.png',
        existing: [
          'confluence-329746840-7f7aa3891dea.png',
          'IDC/images/confluence-329746840-7f7aa3891dea.png',
        ],
        resolvedDestPath: 'confluence-329746840-7f7aa3891dea.png',
      })
    );
    expect(target).toBe('IDC/images/confluence-329746840-7f7aa3891dea.png');
  });
});

describe('rewriteRefPath — markdown refs', () => {
  it('rewrites the path and preserves alt text', () => {
    expect(rewriteRefPath('![image](foo.png)', '/IDC/images/foo.png')).toBe(
      '![image](/IDC/images/foo.png)'
    );
  });

  it('preserves a Markdown title', () => {
    expect(rewriteRefPath('![alt](foo.png "My Title")', '/IDC/images/foo.png')).toBe(
      '![alt](/IDC/images/foo.png "My Title")'
    );
  });

  it('encodes spaces and parentheses in the new path', () => {
    expect(rewriteRefPath('![image](a.png)', '/IDC/images/my image (1).png')).toBe(
      '![image](/IDC/images/my%20image%20%281%29.png)'
    );
  });

  it('collapses an angle-bracketed path into the canonical form', () => {
    // newAbsPath is a raw vault path; encoding happens inside rewriteRefPath.
    expect(rewriteRefPath('![image](<my image.png>)', '/IDC/images/my image.png')).toBe(
      '![image](/IDC/images/my%20image.png)'
    );
  });

  it('preserves a trailing HTML comment outside the reference', () => {
    const input = '![image](foo.png) <!-- confluence-import-image:329746840 -->';
    expect(rewriteRefPath(input, '/IDC/images/foo.png')).toBe(
      '![image](/IDC/images/foo.png) <!-- confluence-import-image:329746840 -->'
    );
  });
});

describe('rewriteRefPath — wiki refs', () => {
  it('rewrites the path of a plain wiki embed', () => {
    expect(rewriteRefPath('![[foo.png]]', '/IDC/images/foo.png')).toBe('![[/IDC/images/foo.png]]');
  });

  it('preserves a wiki alias', () => {
    expect(rewriteRefPath('![[foo.png|My Image]]', '/IDC/images/foo.png')).toBe(
      '![[/IDC/images/foo.png|My Image]]'
    );
  });

  it('preserves a wiki size alias', () => {
    expect(rewriteRefPath('![[foo.png|300]]', '/IDC/images/foo.png')).toBe(
      '![[/IDC/images/foo.png|300]]'
    );
  });

  it('preserves a wiki heading', () => {
    expect(rewriteRefPath('![[foo.png#section]]', '/IDC/images/foo.png')).toBe(
      '![[/IDC/images/foo.png#section]]'
    );
  });

  it('keeps wiki paths unencoded, matching plugin convention', () => {
    expect(rewriteRefPath('![[foo.png]]', '/IDC/images/my image.png')).toBe(
      '![[/IDC/images/my image.png]]'
    );
  });
});

/**
 * Mirrors the core loop of the `normalize-image-links` command using the same
 * pure helpers, so the resolve + rewrite interaction is covered end to end.
 */
function normalizeNoteContent(
  content: string,
  refs: { link: string; start: number; end: number }[],
  opts: {
    notePath: string;
    smartFolderNames: string[];
    existing: string[];
    resolvedDestPath?: string | null;
  }
): { content: string; normalized: number } {
  const exists = (p: string) => opts.existing.includes(p);
  let updated = content;
  let normalized = 0;

  for (const ref of [...refs].sort((a, b) => b.start - a.start)) {
    const slice = updated.slice(ref.start, ref.end);
    if (!slice.startsWith('!')) continue;
    const linkPath = ref.link.split(/[#|]/)[0];
    if (isExternalRefPath(linkPath)) continue;
    const fileName = linkPath.split('/').pop() ?? linkPath;
    if (!fileName || !isImageFileName(fileName)) continue;
    const target = resolveNormalizeTarget({
      fileName,
      notePath: opts.notePath,
      smartFolderNames: opts.smartFolderNames,
      resolvedDestPath: opts.resolvedDestPath ?? null,
      exists,
    });
    if (!target) continue;

    const rewritten = rewriteRefPath(slice, `/${target}`);
    if (rewritten === slice) continue;

    updated = updated.slice(0, ref.start) + rewritten + updated.slice(ref.end);
    normalized++;
  }
  return { content: updated, normalized };
}

describe('normalize command loop — end to end', () => {
  const notePath = 'IDC/2026-12-28 Taipei Data Center migration.md';
  const fileName = 'confluence-329746840-7f7aa3891dea.png';

  it('repoints a root-copy reference at the images/ copy, then is idempotent', () => {
    const original = `![image](${fileName})`;
    const refs = [{ link: fileName, start: 0, end: original.length }];
    const opts = {
      notePath,
      smartFolderNames: ['assets', 'images'],
      // Both copies exist; the images/ copy is the canonical one.
      existing: [fileName, `IDC/images/${fileName}`],
      resolvedDestPath: fileName,
    };

    const first = normalizeNoteContent(original, refs, opts);
    expect(first.content).toBe(`![image](/IDC/images/${fileName})`);
    expect(first.normalized).toBe(1);

    // Second run sees the already-canonical reference and must not touch it.
    const canonical = first.content;
    const canonicalRefs = [
      { link: `IDC/images/${fileName}`, start: 0, end: canonical.length },
    ];
    const second = normalizeNoteContent(canonical, canonicalRefs, opts);
    expect(second.content).toBe(canonical);
    expect(second.normalized).toBe(0);
  });

  it('leaves a reference untouched when no candidate file exists anywhere', () => {
    const original = '![image](missing.png)';
    const refs = [{ link: 'missing.png', start: 0, end: original.length }];
    const result = normalizeNoteContent(original, refs, {
      notePath,
      smartFolderNames: ['assets', 'images'],
      existing: [],
      resolvedDestPath: null,
    });
    expect(result.content).toBe(original);
    expect(result.normalized).toBe(0);
  });

  it('normalizes image refs while leaving note and PDF embeds byte-identical', () => {
    const imageRef = `![image](${fileName})`;
    const noteEmbed = '![[Another Note]]';
    const pdfEmbed = '![[reports/diagram.pdf]]';
    const original = `${noteEmbed}\n${pdfEmbed}\n${imageRef}`;

    const result = normalizeNoteContent(
      original,
      [
        { link: 'Another Note', start: 0, end: noteEmbed.length },
        {
          link: 'reports/diagram.pdf',
          start: noteEmbed.length + 1,
          end: noteEmbed.length + 1 + pdfEmbed.length,
        },
        {
          link: fileName,
          start: original.length - imageRef.length,
          end: original.length,
        },
      ],
      {
        notePath,
        smartFolderNames: ['assets', 'images'],
        existing: [`IDC/images/${fileName}`],
        resolvedDestPath: null,
      }
    );

    expect(result.normalized).toBe(1);
    expect(result.content).toBe(
      `${noteEmbed}\n${pdfEmbed}\n![image](/IDC/images/${fileName})`
    );
  });

  it('never repoints an external URL even when a same-named local image exists', () => {
    const url = 'https://cdn.example.com/logo.png';
    const mdRef = `![logo](${url})`;
    const wikiRef = `![[${url}]]`;
    const original = `${mdRef}\n${wikiRef}`;

    const result = normalizeNoteContent(
      original,
      [
        { link: url, start: 0, end: mdRef.length },
        { link: url, start: mdRef.length + 1, end: original.length },
      ],
      {
        notePath,
        smartFolderNames: ['assets', 'images'],
        // A local look-alike exists and would win resolveNormalizeTarget.
        existing: [`IDC/images/logo.png`],
        resolvedDestPath: null,
      }
    );

    expect(result.content).toBe(original);
    expect(result.normalized).toBe(0);
  });

  it('preserves a trailing HTML comment while normalizing the path', () => {
    const ref = `![image](${fileName})`;
    const original = `${ref} <!-- confluence-import-image:329746840 -->`;
    const result = normalizeNoteContent(
      original,
      [{ link: fileName, start: 0, end: ref.length }],
      {
        notePath,
        smartFolderNames: ['assets', 'images'],
        existing: [`IDC/images/${fileName}`],
        resolvedDestPath: null,
      }
    );
    expect(result.content).toBe(
      `![image](/IDC/images/${fileName}) <!-- confluence-import-image:329746840 -->`
    );
  });
});

describe('isImageExtension / isImageFileName', () => {
  it('accepts every supported extension case-insensitively', () => {
    for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg', 'webp']) {
      expect(isImageExtension(ext)).toBe(true);
      expect(isImageExtension(ext.toUpperCase())).toBe(true);
    }
    expect(isImageFileName('photo.PNG')).toBe(true);
    expect(isImageFileName('archive/sub dir/photo.Jpeg')).toBe(true);
  });

  it('rejects non-image and extensionless names', () => {
    expect(isImageExtension('pdf')).toBe(false);
    expect(isImageExtension('canvas')).toBe(false);
    expect(isImageFileName('diagram.pdf')).toBe(false);
    expect(isImageFileName('board.canvas')).toBe(false);
    expect(isImageFileName('Some Note')).toBe(false);
    expect(isImageFileName('trailing.')).toBe(false);
  });
});

describe('rewriteRefPath — scope: non-image embeds stay untouched', () => {
  it('does not rewrite a note embed', () => {
    const noteEmbed = '![[Another Note]]';
    expect(rewriteRefPath(noteEmbed, '/IDC/Another Note')).toBe(noteEmbed);
  });

  it('does not rewrite a note embed that happens to resolve to a folder path', () => {
    const noteEmbed = '![[IDC/Another Note]]';
    expect(rewriteRefPath(noteEmbed, '/IDC/IDC/Another Note')).toBe(noteEmbed);
  });

  it('does not rewrite a PDF embed', () => {
    const pdfEmbed = '![[reports/diagram.pdf]]';
    expect(rewriteRefPath(pdfEmbed, '/IDC/images/diagram.pdf')).toBe(pdfEmbed);
  });

  it('does not rewrite a canvas embed', () => {
    const canvasEmbed = '![[boards/architecture.canvas]]';
    expect(rewriteRefPath(canvasEmbed, '/IDC/images/architecture.canvas')).toBe(canvasEmbed);
  });

  it('still rewrites an uppercase-extension image embed', () => {
    expect(rewriteRefPath('![[photo.PNG]]', '/IDC/images/photo.PNG')).toBe(
      '![[/IDC/images/photo.PNG]]'
    );
  });

  it('extractRefPath returns null for non-image embeds', () => {
    expect(extractRefPath('![[Another Note]]')).toBeNull();
    expect(extractRefPath('![[a.pdf]]')).toBeNull();
    expect(extractRefPath('![[a.canvas]]')).toBeNull();
  });

  it('extractRefPath returns the path for image embeds', () => {
    expect(extractRefPath('![[images/a.png|300]]')).toBe('images/a.png');
    expect(extractRefPath('![alt](images/a.png "t")')).toBe('images/a.png');
  });
});

describe('isExternalRefPath', () => {
  it('detects absolute URIs with any scheme', () => {
    for (const url of [
      'https://cdn.example.com/logo.png',
      'http://cdn.example.com/logo.png',
      'data:image/png;base64,AAAA',
      'file:///Users/andy/logo.png',
      'ftp://example.com/logo.png',
    ]) {
      expect(isExternalRefPath(url)).toBe(true);
    }
  });

  it('detects protocol-relative URLs', () => {
    expect(isExternalRefPath('//cdn.example.com/logo.png')).toBe(true);
  });

  it('treats vault paths as internal', () => {
    for (const path of ['images/logo.png', 'logo.png', '/IDC/images/logo.png', 'my.image.png']) {
      expect(isExternalRefPath(path)).toBe(false);
    }
  });
});

describe('rewriteRefPath — external references stay untouched', () => {
  it('does not rewrite an https markdown image', () => {
    const ref = '![logo](https://cdn.example.com/logo.png)';
    expect(rewriteRefPath(ref, '/IDC/images/logo.png')).toBe(ref);
  });

  it('does not rewrite an https wiki embed', () => {
    const ref = '![[https://cdn.example.com/logo.png]]';
    expect(rewriteRefPath(ref, '/IDC/images/logo.png')).toBe(ref);
  });

  it('does not rewrite a protocol-relative reference', () => {
    const ref = '![logo](//cdn.example.com/logo.png)';
    expect(rewriteRefPath(ref, '/IDC/images/logo.png')).toBe(ref);
  });

  it('does not rewrite a data URI', () => {
    const ref = '![pixel](data:image/png;base64,iVBORw0KGgo=)';
    expect(rewriteRefPath(ref, '/IDC/images/pixel.png')).toBe(ref);
  });

  it('does not rewrite an https reference wrapped in angle brackets', () => {
    const ref = '![logo](<https://cdn.example.com/logo.png>)';
    expect(rewriteRefPath(ref, '/IDC/images/logo.png')).toBe(ref);
  });

  it('extractRefPath returns null for external references', () => {
    expect(extractRefPath('![logo](https://cdn.example.com/logo.png)')).toBeNull();
    expect(extractRefPath('![[https://cdn.example.com/logo.png]]')).toBeNull();
    expect(extractRefPath('![logo](//cdn.example.com/logo.png)')).toBeNull();
    expect(extractRefPath('![p](data:image/png;base64,AAAA)')).toBeNull();
  });
});

describe('rewriteRefPath — idempotency and non-targets', () => {
  it('leaves an already-canonical markdown ref byte-identical', () => {
    const canonical = '![image](/IDC/images/foo.png)';
    expect(rewriteRefPath(canonical, '/IDC/images/foo.png')).toBe(canonical);
  });

  it('leaves an already-canonical wiki ref byte-identical', () => {
    const canonical = '![[/IDC/images/foo.png|300]]';
    expect(rewriteRefPath(canonical, '/IDC/images/foo.png')).toBe(canonical);
  });

  it('returns non-image text unchanged', () => {
    expect(rewriteRefPath('plain text', '/IDC/images/foo.png')).toBe('plain text');
  });

  it('returns a non-image wikilink unchanged', () => {
    expect(rewriteRefPath('[[Some Note]]', '/IDC/images/foo.png')).toBe('[[Some Note]]');
  });
});
