import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addVersionCommands } from './commands/prototype/version-commands.ts';
import { VersionRefusal } from './commands/prototype/versions.ts';
import { commandT } from './commands/ui/commands.ts';

const state = vi.hoisted(() => ({ root: '', refusal: false, empty: false }));
vi.mock('./project.ts', () => ({ findRoot: () => state.root }));
vi.mock('./commands/prototype/compare.ts', () => ({
  compareVersions: () => {
    const message = state.empty
      ? ''
      : 'FS1_LAST_RAW abcdefghi /home/private/file.js\n at fn (C:\\private\\file.js:1:2)';
    if (state.refusal) throw new VersionRefusal(message);
    throw new Error(message);
  },
}));
// The actual Commander action is exercised, including its text and JSON printing.
beforeEach(() => {
  state.root = mkdtempSync(join(tmpdir(), 'fs1-last-compare-'));
  execFileSync('git', ['init', '-q'], { cwd: state.root, windowsHide: true });
  writeFileSync(join(state.root, 'buffcore.config.ts'), 'export default {};');
  vi.stubEnv('FS1_COMPARE_SECRET', 'abcdefghi');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  rmSync(state.root, { recursive: true, force: true });
});
it.each(
  ['en', 'es'].flatMap((locale) =>
    [false, true].flatMap((json) => [false, true].map((refusal) => ({ locale, json, refusal }))),
  ),
)(
  'FS1 last compare captures thrown hidden values ($locale, JSON=$json, refusal=$refusal)',
  async ({ locale, json, refusal }) => {
    vi.stubEnv('LC_ALL', locale);
    state.refusal = refusal;
    state.empty = false;
    const stdout: string[] = [];
    const stderr: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      stdout.push(String(chunk));
      return true;
    });
    vi.spyOn(console, 'error').mockImplementation((text) => {
      stderr.push(String(text));
    });
    const command = new Command();
    addVersionCommands(command);
    await command.parseAsync(['node', 'ape', 'compare', 'C-001', '1', ...(json ? ['--json'] : [])]);
    expect(process.exitCode).toBe(refusal ? 1 : 2);
    const text = [...stdout, ...stderr].join('');
    for (const hidden of ['FS1_LAST_RAW', 'abcdefghi', '/home/private', 'C:', 'at fn'])
      expect(text).not.toContain(hidden);
    if (json)
      expect(JSON.parse(stdout.join(''))).toMatchObject({
        ok: false,
        reason: 'unexpected',
        diagnostics: { findings: [], total: 0, sentence: 'ui.compare.unexpected' },
        problems: [],
        problemCount: 0,
      });
    else expect(stderr).toEqual([commandT('ui.compare.unexpected')]);
  },
);
it('FS1 last compare without exception words still emits the static diagnostic sentence', async () => {
  state.refusal = false;
  state.empty = true;
  vi.stubEnv('LC_ALL', 'en');
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const command = new Command();
  addVersionCommands(command);
  await command.parseAsync(['node', 'ape', 'compare', 'C-001', '1']);
  expect(errors).toHaveBeenCalledWith(commandT('ui.compare.unexpected'));
  expect(process.exitCode).toBe(2);
});
