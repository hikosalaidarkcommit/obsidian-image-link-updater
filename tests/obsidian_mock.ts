import type { App, Command } from 'obsidian';

// The npm package contains types only; runtime classes normally come from Obsidian.
export class TFolder {
  children: unknown[] = [];
}
export class TFile {}
export class MarkdownView {}
export class Plugin {
  readonly commands: Command[] = [];
  constructor(public app: App) {}
  loadData() { return Promise.resolve(null); }
  registerEvent() {}
  addSettingTab() {}
  addCommand(command: Command): Command {
    this.commands.push(command);
    return command;
  }
}
export class PluginSettingTab {}
export class Setting {}
export class Notice {}
export function normalizePath(path: string): string {
  return path.replace(/^\/+|\/+$/g, '');
}
