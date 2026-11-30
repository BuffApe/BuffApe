import { defineScenes } from '@buffcore/config';
import { Command } from 'commander';
import { afterEach, expect, it, vi } from 'vitest';
import { COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { addPrototypeCommand } from './commands/prototype/index.ts';
import { SCENE_TIMEOUT_MS, sceneTimeoutSeconds } from './commands/prototype/scene-render.ts';
import { pickScenes } from './commands/prototype/snapshot.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { commandFor, resultOf } from './commands/ui/commands.ts';

vi.mock('./commands/prototype/snapshot-command.ts', () => ({ snapshot: vi.fn() }));
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const scenes = defineScenes({
  scenes: ['home', 'design-a', 'design-b', 'settings'].map((key) => ({
    key,
    title: key,
    surface: 'app',
    view: 'V',
    props: {},
  })),
});

it('SP2 runs the union once in scene order, including overlapping globs', () => {
  expect(pickScenes(scenes, ['settings', 'design-*', 'design-b']).map((s) => s.key)).toEqual([
    'design-a',
    'design-b',
    'settings',
  ]);
  expect(pickScenes(scenes, 'settings,design-*').map((s) => s.key)).toEqual([
    'design-a',
    'design-b',
    'settings',
  ]);
});

it('SP2 names each unmatched pattern even when another pattern matches', () => {
  expect(() => pickScenes(scenes, ['home', 'missing-a', 'missing-b'])).toThrow(
    /missing-a[\s\S]+missing-b/,
  );
  expect(() => pickScenes(scenes, ['home', ''])).toThrow('""');
});

it('SP2 treats selected snapshot success as partial, while full-review results still refuse it', () => {
  const json = JSON.stringify({
    ok: true,
    scene: ['home', 'design-*'],
    remade: false,
    problems: [],
  });
  expect(resultOf('snapshot', 0, json, true).state).toBe('passed');
  expect(resultOf('snapshot', 0, json).state).toBe('failed');
  expect(resultOf('post-merge', 0, json, true).state).toBe('failed');
});

it('SP2 keeps repeated scene options and parses the timeout at the CLI door', async () => {
  const cli = new Command();
  addPrototypeCommand(cli);
  await cli.parseAsync(
    [
      'prototype',
      'snapshot',
      '--scene',
      'settings',
      '--scene',
      'design-*',
      '--scene-timeout',
      '0.5',
    ],
    { from: 'user' },
  );
  expect(snapshot).toHaveBeenCalledWith({ scene: ['settings', 'design-*'], sceneTimeout: 0.5 });
});

it('--own-first reaches the snapshot command as a flag', async () => {
  const cli = new Command();
  addPrototypeCommand(cli);
  await cli.parseAsync(['prototype', 'snapshot', '--own-first'], { from: 'user' });
  expect(snapshot).toHaveBeenLastCalledWith({ ownFirst: true });
});

it('SP2 leaves absent selection and timeout unset', async () => {
  const cli = new Command();
  addPrototypeCommand(cli);
  await cli.parseAsync(['prototype', 'snapshot'], { from: 'user' });
  expect(snapshot).toHaveBeenCalledWith({});
  expect(pickScenes(scenes, undefined)).toEqual(scenes.scenes);
  expect(SCENE_TIMEOUT_MS).toBe(30_000);
});

it.each(['0', '-1', 'NaN', 'Infinity', '2147484'])('SP2 refuses invalid timeout %s', (value) => {
  expect(() => sceneTimeoutSeconds(value)).toThrow('--scene-timeout');
});

it.each(['en', 'es'])('SP2 explains patterns and timeouts in %s', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  const cli = new Command();
  addPrototypeCommand(cli);
  const help = cli.commands[0]?.commands
    .find((command) => command.name() === 'snapshot')
    ?.helpInformation();
  expect(help).toContain(locale === 'en' ? 'repeat' : 'repite');
  expect(help?.replace(/\s+/g, ' ')).toContain(locale === 'en' ? 'default 30' : '30 por defecto');
  expect(() => pickScenes(scenes, 'missing')).toThrow(
    locale === 'en' ? 'No scene' : 'Ninguna escena',
  );
});

it('SP2 passes every pattern through studio and MCP argv without a shell', () => {
  const ctx = { seeds: [], changes: [], scenes: ['settings', 'design-*'] };
  expect(commandFor('snapshot', ctx)?.args).toEqual([
    'prototype',
    'snapshot',
    '--scene',
    'settings',
    '--scene',
    'design-*',
    '--scene-timeout',
    '120',
    '--own-first',
    '--json',
  ]);
  expect(commandFor('snapshot:settings,design-*', { seeds: [], changes: [] })?.args).toEqual(
    commandFor('snapshot', ctx)?.args,
  );
  expect(COMMAND_TOOLS.prototype_snapshot?.args({ scene: ctx.scenes })).toEqual([
    'prototype',
    'snapshot',
    '--scene',
    'settings',
    '--scene',
    'design-*',
  ]);
  expect(COMMAND_TOOLS.prototype_snapshot?.args({ scene: 'home' })).toEqual([
    'prototype',
    'snapshot',
    '--scene',
    'home',
  ]);
});
