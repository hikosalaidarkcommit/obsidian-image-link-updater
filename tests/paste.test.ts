import { describe, expect, it, vi } from 'vitest';
import type { App, Editor, MarkdownFileInfo, PluginManifest } from 'obsidian';

import ImageLinkUpdaterPlugin from '../main';
import { TFile, TFolder } from 'obsidian';

type PasteHandler = (event: ClipboardEvent, editor: Editor, info: MarkdownFileInfo) => Promise<void>;

async function setup(folderNames: string[] = []) {
  let paste!: PasteHandler;
  const parent = Object.assign(new TFolder(), { path: 'notes/topic', name: 'topic' });
  parent.children = folderNames.map(name => Object.assign(new TFolder(), { name, path: `${parent.path}/${name}` }));
  const note = Object.assign(new TFile(), { path: 'notes/topic/note.md', parent });
  const rootNote = Object.assign(new TFile(), { path: 'root.md', parent: Object.assign(new TFolder(), { path: '', children: [] }) });
  const createBinary = vi.fn().mockResolvedValue(undefined);
  const getAvailablePathForAttachment = vi.fn().mockResolvedValue('global/photo.png');
  const getActiveFile = vi.fn().mockReturnValue(rootNote);
  const app = {
    workspace: {
      getActiveFile,
      onLayoutReady: vi.fn(),
      on: vi.fn((name: string, callback: PasteHandler) => { if (name === 'editor-paste') paste = callback; }),
    },
    vault: { on: vi.fn(), createBinary },
    fileManager: { getAvailablePathForAttachment },
  } as unknown as App;
  const plugin = new ImageLinkUpdaterPlugin(app, {} as PluginManifest);
  await plugin.onload();
  const blob = new Blob(['image bytes'], { type: 'image/png' });
  const preventDefault = vi.fn();
  const replaceSelection = vi.fn();
  const event = {
    defaultPrevented: false,
    preventDefault,
    clipboardData: { items: [{ kind: 'file', type: blob.type, getAsFile: () => blob }] },
  } as unknown as ClipboardEvent;
  const editor = { replaceSelection } as unknown as Editor;
  const info = { file: note } as MarkdownFileInfo;
  return { plugin, paste, event, editor, info, createBinary, getAvailablePathForAttachment, getActiveFile, preventDefault, replaceSelection };
}

describe('clipboard paste destination', () => {
  it.each([
    [['assets', 'images'], 'notes/topic/assets/'],
    [['images'], 'notes/topic/images/'],
    [[], 'notes/topic/'],
  ] as [string[], string][])('uses the pasted note folder with sibling folders %j', async (folders, prefix) => {
    const ctx = await setup(folders);
    await ctx.paste(ctx.event, ctx.editor, ctx.info);
    expect(ctx.preventDefault).toHaveBeenCalledOnce();
    expect(ctx.createBinary).toHaveBeenCalledOnce();
    const written = ctx.createBinary.mock.calls[0][0] as string;
    expect(written).toMatch(new RegExp(`^${prefix}Pasted image .*\\.png$`));
    expect(ctx.replaceSelection).toHaveBeenCalledWith(`![](/${encodeURI(written)})`);
  });

  it('passes the pasted note path to Obsidian when smart folders are disabled', async () => {
    const ctx = await setup();
    ctx.plugin.settings.smartAttachmentFolder = false;
    await ctx.paste(ctx.event, ctx.editor, ctx.info);
    expect(ctx.getAvailablePathForAttachment).toHaveBeenCalledWith(expect.any(String), 'notes/topic/note.md');
  });

  it('leaves a paste without a source note unclaimed instead of using an unrelated active note', async () => {
    const ctx = await setup();
    await ctx.paste(ctx.event, ctx.editor, { file: null } as MarkdownFileInfo);
    expect(ctx.preventDefault).not.toHaveBeenCalled();
    expect(ctx.createBinary).not.toHaveBeenCalled();
  });
});
