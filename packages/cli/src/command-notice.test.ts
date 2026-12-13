import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addUpdateNotice } from './commands/command-notice.ts';
import { readState, updateState } from './community-state.ts';

/** No registry is ever asked: the cache holds the last check, from a registry no one serves. */
const REGISTRY = 'http://127.0.0.1:9/';
const LINE = /^Studio 0\.9\.1 is out \(you're on 0\.9\.0\): 1 new\./;
let work = '';
let home = '';
let product = '';

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'ape-command-notice-'));
  home = join(work, 'config');
  product = join(work, 'product');
  const cli = join(product, 'node_modules', '@buffcore', 'cli');
  mkdirSync(cli, { recursive: true });
  writeFileSync(join(cli, 'package.json'), JSON.stringify({ displayName: 'Studio' }));
  writeFileSync(join(product, 'buffcore.config.ts'), "export default { buffcore: '0.9.0' };\n");
  updateState((state) => {
    state.lastCheck = {
      at: '2020-01-01T00:00:00.000Z',
      registry: REGISTRY,
      latest: {
        version: '0.9.1',
        repository: null,
        highlights: [
          { version: '0.9.1', date: '', lines: [{ kind: 'new', text: 'A.' }], notesFor: [] },
        ],
      },
    };
  }, home);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(work, { recursive: true, force: true });
});

/** A program with three commands, the notice wired the way main.ts wires it. */
function program(root: string | null = product) {
  const env = { npm_config_registry: REGISTRY, NPM_CONFIG_USERCONFIG: join(work, 'none') };
  const ape = new Command('ape').exitOverride();
  addUpdateNotice(ape, () => root, { env, home });
  ape
    .command('list')
    .option('--json')
    .action((flags: { json?: boolean }) =>
      console.log(flags.json ? JSON.stringify({ items: [1] }, null, 2) : 'one item'),
    );
  ape.command('dev').action(() => console.log('dev'));
  ape
    .command('rows')
    .option('--json')
    .action(() => console.log('[1,2]'));
  return ape;
}

const run = (...args: string[]) => program().parseAsync(['node', 'ape', ...args]);

it('prints the line after a command, on stderr, once a day per product, from the cache', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await run('list');
  expect(log.mock.calls).toEqual([['one item']]);
  expect(String(error.mock.calls[0]?.[0])).toMatch(LINE);
  await run('list');
  expect(error).toHaveBeenCalledTimes(1);
  expect(Object.keys(readState(home).noticeShown)).toHaveLength(1);
});

it('puts updateNotice in a --json object instead of a line, the rest unchanged', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await run('list', '--json');
  const printed = String(log.mock.calls[0]?.[0]);
  expect(JSON.parse(printed)).toEqual({ items: [1], updateNotice: expect.stringMatching(LINE) });
  expect(printed).toContain('\n  "items"');
  expect(error).not.toHaveBeenCalled();
  expect(console.log).toBe(log);
});

it('leaves a JSON list, its own commands and folders outside a product alone', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  await run('rows', '--json');
  await run('dev');
  await program(null).parseAsync(['node', 'ape', 'list']);
  expect(log.mock.calls).toEqual([['[1,2]'], ['dev'], ['one item']]);
  expect(error).not.toHaveBeenCalled();
  expect(readState(home).noticeShown).toEqual({});
});

it('is silent when the check is off', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  updateState((state) => {
    state.versionCheck = false;
  }, home);
  await run('list');
  expect(error).not.toHaveBeenCalled();
});
