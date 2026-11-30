import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ModuleManifest } from '@buffcore/server';
import { Command } from 'commander';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { add } from './commands/extension/add.ts';
import { readGrants } from './commands/extension/grants.ts';
import { addExtensionCommands } from './commands/extension/index.ts';
import { en } from './commands/extension/places.en.ts';
import { es } from './commands/extension/places.es.ts';
import { readPlaces } from './commands/extension/places-approval.ts';
import {
  approvePlacesCommand,
  promptPlaces,
  terminal,
} from './commands/extension/places-terminal.ts';
import type { Steps } from './commands/extension/steps.ts';
import { cleanup, config, git, grant, product, put } from './test/places-fixture.ts';

vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  loadEnv: () => ({ APE_ENV: 'development' }),
}));
vi.mock('./commands/extension/preflight.ts', () => ({ preflight: vi.fn() }));
const previousExit = process.exitCode;
const manifest = {
  key: 'a',
  description: 'Example extension.',
  scope: 'app',
  requires: { buffcore: '*' },
  extension: {
    reads: [],
    hosts: ['x.example', 'y.example'],
    places: [
      { host: 'x.example', who: 'Signing service', fields: ['email', 'name'] },
      { host: 'y.example', who: 'Delivery service', fields: ['address'] },
    ],
  },
} satisfies ModuleManifest;
beforeEach(() => {
  vi.stubEnv('CI', '');
  vi.stubEnv('LC_ALL', 'en');
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = previousExit;
});
const io = (answer = 'yes', interactive = true) => ({
  interactive,
  log: vi.fn(),
  question: vi.fn(async () => answer),
});

describe('the person’s terminal door', () => {
  it.each([
    { answer: 'no', tty: true, ci: '' },
    { answer: 'yes', tty: false, ci: '' },
    { answer: 'yes', tty: true, ci: '1' },
  ])('approve-places exits 1 while approval is missing: %j', async ({ answer, tty, ci }) => {
    vi.stubEnv('CI', ci);
    await approvePlacesCommand(product(), io(answer, tty));
    expect(process.exitCode).toBe(1);
  });
  it('approve-places exits 0 only when nothing is missing', async () => {
    await approvePlacesCommand(product({}), io());
    expect(process.exitCode).toBe(0);
    await approvePlacesCommand(product(), io());
    expect(process.exitCode).toBe(0);
  });
  it('asks once, accepts literal yes, shows the fields, and records the local person and commit', async () => {
    const root = product();
    const input = io();
    await promptPlaces(root, input, [manifest]);
    expect(input.question).toHaveBeenCalledTimes(1);
    expect(input.log.mock.calls.flat().join('\n')).toMatch(
      /a sends.*x.example[\s\S]*Signing service.*email.*name/,
    );
    expect(readPlaces(root).approvals[0]?.signatures[0]).toMatchObject({
      by: 'person@example.test',
      commit: git(root, 'rev-parse', 'HEAD'),
      fingerprint: 'a@x.example',
    });
    await promptPlaces(root, input, [manifest]);
    expect(input.question).toHaveBeenCalledTimes(1);
  });

  it.each(['', 'y', 'YES', 'no', '--yes', 'true', 'sí'])(
    'refuses %j and writes nothing',
    async (answer) => {
      const root = product();
      await promptPlaces(root, io(answer), [manifest]);
      expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
    },
  );
  it.each([
    { tty: false, ci: '' },
    { tty: false, ci: '1' },
    { tty: true, ci: '1' },
  ])('does not ask or record in agent-shaped runs: %j', async ({ tty, ci }) => {
    vi.stubEnv('CI', ci);
    vi.stubEnv('APE_ALLOW_LIVE_AI', '1');
    vi.stubEnv('APE_APPROVE_PLACES', 'yes');
    const root = product();
    const input = io('yes', tty);
    await promptPlaces(root, input, [manifest]);
    expect(input.question).not.toHaveBeenCalled();
    expect(input.log.mock.calls.flat().join('\n')).toMatch(
      /x.example[\s\S]*Signing service[\s\S]*ape extension approve-places[\s\S]*studio/,
    );
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });

  it('asks only for the missing place after a version adds one', async () => {
    const root = product();
    await promptPlaces(root, io(), [manifest]);
    config(root, { a: grant('x.example', 'y.example') });
    const input = io();
    await promptPlaces(root, input, [manifest]);
    expect(input.question).toHaveBeenCalledTimes(1);
    expect(input.log.mock.calls.flat().join('\n')).not.toContain('x.example');
    expect(readPlaces(root).approvals).toHaveLength(2);
  });

  it('refuses grants changed while answering and leaves no record', async () => {
    const root = product();
    const input = io();
    input.question.mockImplementation(async () => {
      config(root, { a: grant('y.example') });
      return 'yes';
    });
    await expect(promptPlaces(root, input, [manifest])).rejects.toThrow(/terminal/);
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });

  it('rejects skip flags on the explicit command before it can call the action', async () => {
    for (const flag of ['--yes', '--force', '--approve', '--ci']) {
      const cli = new Command().exitOverride().configureOutput({ writeErr() {} });
      addExtensionCommands(cli);
      await expect(
        cli.parseAsync(['extension', 'approve-places', flag], { from: 'user' }),
      ).rejects.toMatchObject({ code: 'commander.unknownOption' });
    }
  });

  it('has every new sentence in English and Spanish', () => {
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
    expect(Object.values(es).every((s) => s.trim())).toBe(true);
  });

  it('the real CLI cannot turn piped yes, CI or skip flags into an approval', () => {
    const entry = fileURLToPath(new URL('../bin/ape.mjs', import.meta.url));
    const root = product();
    for (const [ci, flags] of [
      ['', []],
      ['1', []],
      ['1', ['--yes']],
    ] as const) {
      const result = spawnSync(process.execPath, [entry, 'extension', 'approve-places', ...flags], {
        cwd: root,
        encoding: 'utf8',
        input: 'yes\n',
        timeout: 30_000,
        windowsHide: true,
        env: { ...process.env, CI: ci, APE_AI_MODE: 'fixture', APE_APPROVE_PLACES: 'yes' },
      });
      expect(result.error).toBeUndefined();
      if (flags.length) expect(result.status).not.toBe(0);
      else {
        expect(result.status).toBe(1);
        expect(result.stdout).toContain('ape extension approve-places');
        expect(result.stdout).toContain('x.example');
      }
      expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
    }
  }, 120_000);
});

describe('ape add always asks for places independently of its grant flag', () => {
  it('prints the human approval command when non-TTY add refuses installation without --yes', async () => {
    const root = product({});
    const dir = join(root, 'extensions/a');
    put(
      root,
      'extensions/a/package.json',
      JSON.stringify({ name: '@example/a', type: 'module', exports: './index.js' }),
    );
    put(root, 'extensions/a/index.js', `export default ${JSON.stringify(manifest)};`);
    const steps: Steps = {
      interactive: false,
      log: vi.fn(),
      ask: vi.fn(),
      install: vi.fn(),
      migrate: vi.fn(),
      tables: vi.fn(),
      refuseWhileDev: vi.fn(),
    };
    await expect(add(dir, {}, steps, root)).rejects.toThrow(/Nobody is here/);
    expect(steps.log).toHaveBeenCalledWith(expect.stringContaining('ape extension approve-places'));
    expect(steps.ask).not.toHaveBeenCalled();
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
  });
  async function install(
    yes: boolean,
    interactive: boolean,
    answer: string,
    ci = '',
    beforeAdd?: (root: string, steps: Steps) => void,
  ) {
    vi.stubEnv('CI', ci);
    const root = product({});
    put(
      root,
      'buffcore.config.ts',
      'const defineProduct = (p) => p;\nexport default defineProduct({\n  extensions: {\n  },\n});\n',
    );
    const dir = join(root, 'extensions/a');
    put(root, 'src/app.ts', "import { extensions } from './extensions.gen.ts';");
    put(
      root,
      'extensions/a/package.json',
      JSON.stringify({ name: '@example/a', type: 'module', exports: './index.js' }),
    );
    put(root, 'extensions/a/index.js', `export default ${JSON.stringify(manifest)};`);
    const prior = terminal.interactive;
    terminal.interactive = interactive;
    const question = vi.spyOn(terminal, 'question').mockResolvedValue(answer);
    const steps: Steps = {
      interactive,
      log: vi.fn(),
      ask: vi.fn(async () => true),
      install: vi.fn(),
      migrate: vi.fn(async () => {}),
      tables: vi.fn(),
      refuseWhileDev: vi.fn(),
    };
    try {
      beforeAdd?.(root, steps);
      await add(dir, { yes }, steps, root);
    } finally {
      terminal.interactive = prior;
    }
    return { root, steps, question };
  }
  it('records on a TTY only after literal yes, even with --yes', async () => {
    const { root, question, steps } = await install(true, true, 'yes');
    expect(question).toHaveBeenCalledTimes(1);
    expect(steps.ask).not.toHaveBeenCalled();
    expect(readPlaces(root).approvals).toHaveLength(2);
  });
  it.each([
    { tty: false, answer: 'yes', ci: '' },
    { tty: true, answer: 'no', ci: '' },
    { tty: true, answer: 'yes', ci: '1' },
  ])('--yes cannot approve: %j', async ({ tty, answer, ci }) => {
    const { root, steps, question } = await install(true, tty, answer, ci);
    expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
    expect(readFileSync(join(root, 'buffcore.config.ts'), 'utf8')).toContain('places');
    expect(steps.install).toHaveBeenCalledTimes(1);
    expect(steps.migrate).toHaveBeenCalledOnce();
    expect(
      JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies['@example/a'],
    ).toMatch(/^link:/);
    expect((await readGrants(root)).a?.places).toEqual(['x.example', 'y.example']);
    expect(existsSync(join(root, 'src/extensions.gen.ts'))).toBe(true);
    if (!tty || ci) expect(question).not.toHaveBeenCalled();
  });
  it.each(['identity', 'config'])(
    'undoes the grant and API dependency when places confirmation fails: %s',
    async (failure) => {
      let root = '';
      let steps: Steps | undefined;
      await expect(
        install(true, true, 'yes', '', (folder, actions) => {
          root = folder;
          steps = actions;
          vi.mocked(terminal.question).mockImplementation(async () => {
            expect((await readGrants(root)).a?.places).toEqual(['x.example', 'y.example']);
            if (failure === 'identity') git(root, 'config', 'user.email', '');
            else
              put(
                root,
                'buffcore.config.ts',
                `${readFileSync(join(root, 'buffcore.config.ts'), 'utf8')}\n// another edit\n`,
              );
            return 'yes';
          });
        }),
      ).rejects.toThrow(failure === 'identity' ? /email/ : /terminal/);
      expect(await readGrants(root)).toEqual({});
      expect(
        JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies,
      ).not.toHaveProperty('@example/a');
      expect(steps?.install).toHaveBeenCalledTimes(2);
      expect(steps?.migrate).not.toHaveBeenCalled();
      expect(existsSync(join(root, 'src/extensions.gen.ts'))).toBe(false);
      expect(existsSync(join(root, 'plan/places.json'))).toBe(false);
      if (failure === 'config')
        expect(readFileSync(join(root, 'buffcore.config.ts'), 'utf8')).toContain('// another edit');
    },
  );
});
