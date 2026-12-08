import './test/without-studio-lock.ts';
import type { Server } from 'node:http';
import { Command } from 'commander';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as shutdown from './commands/ui/chat/shutdown.ts';
import { commandFor } from './commands/ui/commands.ts';
import { addUiCommand, ui } from './commands/ui/index.ts';
import * as page from './commands/ui/page.ts';
import * as server from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import * as project from './project.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function localUi() {
  vi.useFakeTimers();
  vi.spyOn(project, 'findRoot').mockReturnValue(process.cwd());
  vi.spyOn(project, 'loadEnv').mockReturnValue({ APE_API_PORT: 7700 } as ReturnType<
    typeof project.loadEnv
  >);
  vi.spyOn(project, 'loadProduct').mockResolvedValue({ name: 'Test' } as Awaited<
    ReturnType<typeof project.loadProduct>
  >);
  vi.spyOn(shutdown, 'installShutdown').mockImplementation(() => {});
  vi.spyOn(Stack.prototype, 'check').mockResolvedValue();
  const script = vi.spyOn(page, 'pageScript').mockResolvedValue('script');
  const create = vi
    .spyOn(server, 'createUiServer')
    .mockReturnValue({ once: vi.fn() } as unknown as Server);
  vi.spyOn(server, 'listenLocal').mockResolvedValue(7710);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  return { create, script, log };
}

describe('the local studio language', () => {
  it.each([
    ['en_US.UTF-8', 'Recorded from the studio after saving the source.'],
    ['es_ES.UTF-8', 'Registrado desde el estudio tras guardar el código.'],
  ])('records the saved source without assuming an agent commit in %s', (locale, reason) => {
    vi.stubEnv('LC_ALL', locale);
    expect(commandFor('version:C-001', { changes: ['C-001'], seeds: [] })?.args).toEqual([
      'prototype',
      'version',
      'C-001',
      '--why',
      reason,
      '--json',
    ]);
  });
  it.each([
    ['es', 'en_US.UTF-8', 'El estudio está en', '--studio ya no es necesario'],
    ['en', 'es_ES.UTF-8', 'The studio is at', '--studio is no longer needed'],
  ])(
    '--lang %s overrides the terminal locale and reaches the page',
    async (lang, env, address, notice) => {
      vi.stubEnv('LC_ALL', env);
      vi.stubEnv('LANG', env);
      const { create, script, log } = localUi();
      const program = new Command();
      addUiCommand(program);
      await program.parseAsync(['node', 'ape', 'ui', '--lang', lang, '--studio', '--no-open']);
      await create.mock.calls[0]?.[0].script();
      expect(script).toHaveBeenCalledWith(undefined, lang);
      expect(log).toHaveBeenCalledWith(expect.stringContaining(address));
      expect(log).toHaveBeenCalledWith(expect.stringContaining(notice));
      expect(process.env.LC_ALL).toBe(env);
      expect(process.env.LANG).toBe(env);
    },
  );

  it.each([
    ['es_MX.UTF-8', 'en_US.UTF-8', 'El estudio está en'],
    ['', 'es_ES.UTF-8', 'El estudio está en'],
    ['en_US.UTF-8', 'es_ES.UTF-8', 'The studio is at'],
  ])(
    'without --lang keeps LC_ALL=%s and LANG=%s for the terminal only',
    async (all, lang, address) => {
      vi.stubEnv('LC_ALL', all);
      vi.stubEnv('LANG', lang);
      const { create, script, log } = localUi();
      await ui({ open: false });
      await create.mock.calls[0]?.[0].script();
      expect(script).toHaveBeenCalledWith(undefined, undefined);
      expect(log).toHaveBeenCalledWith(expect.stringContaining(address));
    },
  );

  it.each([
    ['ja', 'ja'],
    ['zh-CN', 'zh'],
    ['pt-BR', 'pt'],
    ['ru', 'ru'],
  ])('--lang %s opens the studio in %s, the terminal in English', async (lang, page) => {
    vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
    const { create, script, log } = localUi();
    const program = new Command();
    addUiCommand(program);
    await program.parseAsync(['node', 'ape', 'ui', '--lang', lang, '--no-open']);
    await create.mock.calls[0]?.[0].script();
    expect(script).toHaveBeenCalledWith(undefined, page);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('The studio is at'));
  });

  it.each(['de', 'ES', 'es-MX', 'fr-CA', ''])(
    'refuses unsupported language %j before loading the product',
    async (lang) => {
      vi.stubEnv('LC_ALL', 'en_US.UTF-8');
      const { create } = localUi();
      const program = new Command().exitOverride().configureOutput({ writeErr: () => {} });
      addUiCommand(program);
      await expect(program.parseAsync(['node', 'ape', 'ui', '--lang', lang])).rejects.toThrow(
        'Use --lang with en, zh-CN, ja, ko, es, fr, pt-BR, tr or ru.',
      );
      expect(project.findRoot).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );
});
