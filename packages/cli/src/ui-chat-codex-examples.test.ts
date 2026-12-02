import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { agentFiles, CODEX_SETTINGS } from './commands/agents/files.ts';
import { hostGitSync } from './commands/safe-git.ts';
import { CODEX_EXAMPLES_ENV } from './commands/ui/chat/codex-examples.ts';
import { launchInput, startCodingTurn } from './commands/ui/chat/launch-input.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import { initFixtureGit } from './test/fixture-git.ts';

it.each([false, true])(
  'copies only declared, committed example bytes (wildcard=%s)',
  (wildcard) => {
    const scratch = mkdtempSync(join(tmpdir(), 'ape-codex-test-'));
    let copies: ReturnType<typeof launchInput>['examples'];
    try {
      const product = join(scratch, 'product');
      mkdirSync(product);
      initFixtureGit(product);
      const hidden = [
        '.env',
        '.env.*',
        '!.env.example',
        '.secrets/',
        '*.key',
        '/private/.env.example',
      ];
      if (wildcard) hidden.push('!*.example');
      const settings = agentFiles(
        { hidden, protected: [], owners: [] },
        { config: 'buffcore.config.ts', pnpm: '9.15.4', read: () => undefined },
      )[CODEX_SETTINGS] as string;
      const approved = 'DATABASE_URL=postgres://192.0.2.1/fixture\n';
      const files = {
        [CODEX_SETTINGS]: settings,
        '.env.example': approved,
        'apps/api/.env.example': 'FIXTURE=1\n',
        'apps/site/config.example': 'FIXTURE=2\n',
        '.env.local': 'fixture secret\n',
        '.env/config.example': 'fixture secret\n',
        '.env.production/config.example': 'fixture secret\n',
        'apps/.ENV.Preview/nested/.env.example': 'fixture secret\n',
        '.secrets/settings.example': 'fixture secret\n',
        'private/.env.example': 'fixture secret\n',
      };
      for (const [name, value] of Object.entries(files)) {
        const target = join(product, name);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, value);
      }
      hostGitSync(product, ['add', '--', ...Object.keys(files)]);
      hostGitSync(product, ['commit', '-m', 'Approved fixtures']);
      const tree = join(product, '.ape', 'worktrees', 'C-001');
      hostGitSync(product, ['worktree', 'add', '-b', 'change/C-001-fixture', tree]);
      const original = join(tree, '.env.example');
      writeFileSync(original, 'Changed on disk\n');
      if (process.platform === 'win32') {
        writeFileSync(`${original}:private.key`, 'Planted NTFS stream');
        expect(readFileSync(`${original}:private.key`, 'utf8')).toBe('Planted NTFS stream');
      }
      const chat = new ChatStore(product).create(
        { page: 'work', work: 'coding', change: 'C-001' },
        'codex',
      );
      const run: Active = {
        chat,
        tree,
        contained: false,
        stopped: false,
        fallback: false,
        images: [],
      };
      const { spec, examples } = launchInput(run, product, '', () => {});
      copies = examples;
      expect(spec.env?.[CODEX_EXAMPLES_ENV]).toBeDefined();
      const copied = spec.env?.[CODEX_EXAMPLES_ENV] as string;
      expect(spec.args).toContainEqual(
        expect.stringContaining(`${CODEX_EXAMPLES_ENV}=${JSON.stringify(copied)}`),
      );
      expect(spec.args).toContainEqual(expect.stringContaining(`${JSON.stringify(copied)}="read"`));
      expect(settings).toContain('"**/.env.*" = "deny"');
      const file = join(copied, '.env.example');
      expect(readFileSync(file, 'utf8')).toBe(approved);
      if (process.platform === 'win32') {
        expect(() => readFileSync(`${file}:private.key`, 'utf8')).toThrow(/ENOENT/);
        expect(spec.args).toContainEqual(expect.stringContaining('"**/*.example"="deny"'));
      }
      expect(readFileSync(join(copied, 'apps/api/.env.example'), 'utf8')).toBe('FIXTURE=1\n');
      for (const name of [
        '.env.local',
        '.env/config.example',
        '.env.production/config.example',
        'apps/.ENV.Preview/nested/.env.example',
        '.secrets/settings.example',
        'private/.env.example',
      ])
        expect(() => readFileSync(join(copied, name), 'utf8')).toThrow(/ENOENT/);
      const other = join(copied, 'apps/site/config.example');
      if (wildcard) expect(readFileSync(other, 'utf8')).toBe('FIXTURE=2\n');
      else expect(() => readFileSync(other, 'utf8')).toThrow(/ENOENT/);
      expect(spec.env?.APE_CODEX_EXAMPLES_ROOT).toBe(tree);
      expect(spec.args).toContainEqual(
        expect.stringContaining(`APE_CODEX_EXAMPLES_ROOT=${JSON.stringify(tree)}`),
      );

      const child = new EventEmitter() as ChildProcess;
      const spawn = vi.fn(() => child);
      expect(startCodingTurn(spawn, spec, run, undefined, examples)).toBe(child);
      expect(spawn.mock.calls).toHaveLength(1);
      child.emit('close');
      expect(() => readFileSync(file, 'utf8')).toThrow(/ENOENT/);
    } finally {
      copies?.close();
      rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    }
  },
  120_000,
);
