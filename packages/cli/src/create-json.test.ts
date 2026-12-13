import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addOwner } from '@buffcore/modules/identity';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';
import { createTranslator, nextCommands } from './commands/create-steps.ts';
import { realSteps } from './commands/extension/steps.ts';
import { ownerAdd } from './commands/owner.ts';

vi.mock('node:fs/promises', async (actual) => {
  const fs = await actual<typeof import('node:fs/promises')>();
  return { ...fs, chmod: vi.fn(fs.chmod) };
});

vi.mock('@buffcore/modules/identity', () => ({
  addOwner: vi.fn(
    async (_ctx: unknown, input: { email: string }, password: () => Promise<string>) => {
      expect(await password()).toBe('synthetic-password');
      return { email: input.email };
    },
  ),
}));

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const bin = join(repo, 'packages/cli/bin/ape.mjs');
const dirs: string[] = [];
const lookup = vi.hoisted(() => ({ missing: false }));
vi.mock('./bundled.ts', async (actual) => ({
  ...(await actual<typeof import('./bundled.ts')>()),
  bundledPath: () => (lookup.missing ? null : join(repo, '.claude/skills')),
}));

afterEach(() => {
  lookup.missing = false;
  process.exitCode = 0;
  vi.restoreAllMocks();
  vi.clearAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'ape-create-json-'));
  dirs.push(dir);
  return dir;
}

/** A Git identity of the test's own, so the host's settings (or none) never change the output. */
function gitIdentity() {
  const file = join(folder(), 'gitconfig');
  writeFileSync(file, '[user]\nname = Product Founder\nemail = founder@example.test\n');
  return { ...process.env, GIT_CONFIG_GLOBAL: file, GIT_CONFIG_NOSYSTEM: '1' };
}

function run(args: string[], cwd = folder()) {
  return spawnSync(process.execPath, [bin, ...args], {
    cwd,
    env: gitIdentity(),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 20_000,
  });
}

describe('ape create --json', () => {
  it.each([false, true])(
    'sets .githooks files to 0755, including existing hooks with --here=%s',
    async (here) => {
      const cwd = folder();
      vi.spyOn(process, 'cwd').mockReturnValue(cwd);
      vi.spyOn(console, 'log').mockImplementation(() => {});
      if (here) {
        mkdirSync(join(cwd, '.githooks'));
        writeFileSync(join(cwd, '.githooks/commit-msg'), '# custom hook\n');
        chmodSync(join(cwd, '.githooks/commit-msg'), 0o644);
      }
      await create('demo', { here });
      const target = here ? cwd : join(cwd, 'demo');
      for (const name of ['commit-msg', 'pre-commit']) {
        const hook = join(target, '.githooks', name);
        // NTFS does not retain POSIX execute bits: check the chmod mode passed on Windows.
        expect(chmod).toHaveBeenCalledWith(hook, 0o755);
        if (process.platform !== 'win32') expect(statSync(hook).mode & 0o777).toBe(0o755);
      }
      if (here)
        expect(readFileSync(join(target, '.githooks/commit-msg'), 'utf8')).toBe('# custom hook\n');
    },
  );
  it('reports a missing runtime executable as exit 2 with JSON and no extra output', () => {
    const cwd = folder();
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'path'),
    );
    const failed = spawnSync(process.execPath, [bin, 'create', 'my-app', '--json'], {
      cwd,
      encoding: 'utf8',
      env: { ...env, PATH: cwd },
      timeout: 20_000,
    });
    expect(failed.status).toBe(2);
    expect(failed.stderr).toBe('');
    expect(failed.stdout.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(failed.stdout)).toEqual({
      created: null,
      error: expect.stringContaining('git'),
    });
  }, 30_000);

  it('writes one line, no prose, with the product, ports and executable steps', () => {
    const cwd = folder();
    const made = run(['create', 'my-app', '--json', '--block', '46', '--example'], cwd);
    expect(made.status).toBe(0);
    expect(made.stderr).toBe('');
    expect(made.stdout.trim().split('\n')).toHaveLength(1);
    const result = JSON.parse(made.stdout);
    expect(result).toEqual({
      created: 'my-app',
      path: join(cwd, 'my-app'),
      block: '46',
      ports: {
        api: 4600,
        admin: 4601,
        app: 4602,
        studio: 4610,
        postgres: 4632,
        redis: 4679,
        rustfs: 4690,
      },
      next: expect.any(Array),
      agents: { mcp: '.mcp.json', plugin: 'buffcore@buffcore' },
      platforms: ['web', 'ios', 'android'],
    });
    expect(result.next[0]).toBe('cd my-app');
    expect(result.next.at(-2)).toBe('pnpm bootstrap');
    expect(result.next.at(-1)).toBe('pnpm dev');
    expect(result.next.every((step: string) => !step.includes(' && '))).toBe(true);
    expect(result.next[1]).toContain('APE_BUFFCORE_PATH');
    expect(existsSync(join(result.path, 'apps/api/src/modules/tasks/manifest.ts'))).toBe(true);
    expect(JSON.parse(readFileSync(join(result.path, result.agents.mcp), 'utf8'))).toEqual({
      mcpServers: {
        ape: { command: 'node', args: ['node_modules/@buffcore/cli/bin/ape.mjs', 'mcp'] },
      },
    });
  }, 30_000);

  it('makes a web-only product with --platforms web, and says so in its JSON', () => {
    const cwd = folder();
    const made = run(['create', 'my-app', '--json', '--platforms', 'web'], cwd);
    expect(made.status).toBe(0);
    expect(JSON.parse(made.stdout).platforms).toEqual(['web']);
    expect(readFileSync(join(cwd, 'my-app', 'buffcore.config.ts'), 'utf8')).toContain(
      "platforms: ['web'],",
    );
  }, 30_000);

  it('reports the platforms an existing config really lists with --here, not the ones asked for', () => {
    const cwd = folder();
    writeFileSync(
      join(cwd, 'buffcore.config.ts'),
      "export default { name: 'mine', platforms: ['web', 'android'] };\n",
    );
    const made = run(['create', 'my-app', '--here', '--json', '--platforms', 'web,ios'], cwd);
    expect(made.status).toBe(0);
    expect(JSON.parse(made.stdout).platforms).toEqual(['web', 'android']);
    expect(readFileSync(join(cwd, 'buffcore.config.ts'), 'utf8')).toContain("['web', 'android']");
  }, 30_000);

  it.each(['ios', 'web,windows'])(
    'refuses --platforms %s with exit 1 and JSON, writing nothing',
    (list) => {
      const cwd = folder();
      const refused = run(['create', 'my-app', '--json', '--platforms', list], cwd);
      expect(refused.status).toBe(1);
      expect(JSON.parse(refused.stdout)).toEqual({ created: null, error: expect.any(String) });
      expect(existsSync(join(cwd, 'my-app'))).toBe(false);
    },
    30_000,
  );

  it('ends its text output with the MCP and Claude Code plugin offer, then the repository', () => {
    const made = run(['create', 'my-app']);
    expect(made.status).toBe(0);
    expect(made.stderr).toBe('');
    // The repository comes from the package, so the test names no product.
    const cliPackage = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as {
      repository: { url: string };
    };
    const repository = cliPackage.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
    expect(made.stdout.trim().split(/\r?\n/).slice(-5)).toEqual([
      'Your product’s .mcp.json already runs ape mcp.',
      'Your product already has its agent skills in .claude/skills.',
      '',
      `BuffCore is open source: ${repository}`,
      'A star there helps others find it.',
    ]);
    expect(made.stdout).not.toContain('/plugin');
  }, 30_000);

  it.each([
    ['Bad-Name', []],
    ['my-app', ['--block', '70']],
    ['my-app', ['--block', '65']],
    ['my-app', ['--block', '4']],
  ])(
    'refuses %s %j with exit 1 and JSON, writing nothing',
    (name, flags) => {
      const cwd = folder();
      const refused = run(['create', name, '--json', ...flags], cwd);
      expect(refused.status).toBe(1);
      expect(refused.stderr).toBe('');
      expect(JSON.parse(refused.stdout)).toEqual({ created: null, error: expect.any(String) });
      expect(existsSync(join(cwd, name))).toBe(false);
    },
    30_000,
  );

  it('refuses an existing folder unless --here was explicit', () => {
    const cwd = folder();
    mkdirSync(join(cwd, 'my-app'));
    const refused = run(['create', 'my-app', '--json'], cwd);
    expect(refused.status).toBe(1);
    expect(JSON.parse(refused.stdout).error).toContain('--here');
    const made = run(['create', 'my-app', '--here', '--json'], join(cwd, 'my-app'));
    expect(made.status).toBe(0);
    expect(JSON.parse(made.stdout).path).toBe(join(cwd, 'my-app'));
    expect(JSON.parse(made.stdout).next[0]).not.toMatch(/^cd /);
  }, 30_000);

  it('reports a missing bundle as exit 2 and a single JSON result', async () => {
    lookup.missing = true;
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(process, 'cwd').mockReturnValue(folder());
    await create('my-app', { here: true, json: true });
    expect(process.exitCode).toBe(2);
    expect(output).toHaveBeenCalledOnce();
    expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toEqual({
      created: null,
      error: expect.stringContaining('agent skills'),
    });
  });
});

describe('first steps without a terminal', () => {
  it('does not open the app or wait on an open input stream without the password flag', async () => {
    const input = new PassThrough();
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(input as unknown as typeof process.stdin);
    const open = vi.fn();
    await expect(ownerAdd('ada@example.test', {}, { root: folder(), open })).rejects.toMatchObject({
      exitCode: 2,
    });
    expect(open).not.toHaveBeenCalled();
    input.destroy();
  });

  it('uses explicit password stdin without asking, forwarding only identity options', async () => {
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(
      Readable.from(['synthetic-password\n']) as typeof process.stdin,
    );
    const close = vi.fn();
    const app = {
      ctx: () => ({}),
      env: { APE_ADMIN_URL: 'https://example.test' },
      product: {},
      close,
    };
    const log = vi.fn();
    await ownerAdd(
      'ada@example.test',
      { passwordStdin: true, name: 'Ada' },
      {
        root: folder(),
        open: async () => app as never,
        log,
      },
    );
    expect(addOwner).toHaveBeenCalledWith(
      {},
      { email: 'ada@example.test', name: 'Ada' },
      expect.any(Function),
    );
    expect(log.mock.calls.flat().join('\n')).not.toContain('synthetic-password');
    expect(close).toHaveBeenCalledOnce();
  });

  it('guards the real extension prompt against waiting without --yes', async () => {
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(
      new PassThrough() as unknown as typeof process.stdin,
    );
    await expect(realSteps.ask('Grant it?')).rejects.toMatchObject({
      exitCode: 2,
      message: expect.stringContaining('--yes'),
    });
  });
  it.each([
    [['owner', 'add', 'ada@example.test'], '--password-stdin'],
    [['add', '@buffcore/example'], '--yes'],
  ])(
    '%j refuses immediately, naming %s',
    (args, flag) => {
      const refused = run(args);
      expect(refused.error).toBeUndefined();
      expect(refused.status).toBe(2);
      expect(refused.stderr).toContain(flag);
      expect(refused.stdout).toBe('');
    },
    30_000,
  );
});

describe('agent entry points', () => {
  it('publishes the unscoped launcher at the same version as the scoped one', () => {
    const scoped = JSON.parse(readFileSync(join(repo, 'packages/create/package.json'), 'utf8'));
    const pkg = JSON.parse(
      readFileSync(join(repo, 'packages/create-buffcore/package.json'), 'utf8'),
    );
    expect(pkg).toMatchObject({
      name: 'create-buffcore',
      version: scoped.version,
      bin: { 'create-buffcore': './bin/create.mjs' },
      license: 'Apache-2.0',
      files: ['bin', 'LICENSE', 'NOTICE'],
      publishConfig: { access: 'public', exports: {} },
      dependencies: { '@buffcore/cli': 'workspace:*' },
    });
  });

  it('runs the unscoped bin without questions, preserving refusal JSON and exit 1', () => {
    const result = spawnSync(
      process.execPath,
      [join(repo, 'packages/create-buffcore/bin/create.mjs'), 'Bad-Name', '--json'],
      { cwd: folder(), encoding: 'utf8', timeout: 20_000 },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({ created: null, error: expect.any(String) });
  }, 30_000);

  it('uses a scoped creator so publication follows the configured @buffcore registry', () => {
    const pkg = JSON.parse(readFileSync(join(repo, 'packages/create/package.json'), 'utf8'));
    expect(pkg.name).toBe('@buffcore/create');
    expect(pkg.bin).toEqual({ create: './bin/create.mjs' });
    expect(pkg.exports).toBeUndefined();
    expect(pkg.publishConfig?.exports).toEqual({});
  });
  it('prints the source link as an executable command even with spaces in paths', () => {
    const script = join(folder(), 'a script.mjs');
    writeFileSync(
      script,
      'console.log(JSON.stringify({ args: process.argv.slice(2), root: process.env.APE_BUFFCORE_PATH }));',
    );
    const sourceBin = pathToFileURL(join(repo, 'packages/cli/bin/ape.mjs')).href;
    const command = nextCommands(null, true)[0]?.replace(
      sourceBin,
      pathToFileURL(script).href,
    ) as string;
    const result = spawnSync(command, { shell: true, encoding: 'utf8', timeout: 10_000 });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({ args: ['link'], root: repo });
  });

  it('has English and Spanish creation messages, including the input flags', () => {
    expect(createTranslator.t('es', 'create.next')).toBe('Siguiente:');
    expect(createTranslator.t('en', 'create.passwordStdinFlag')).toContain('standard input');
    expect(createTranslator.t('es', 'create.passwordStdinFlag')).toContain('entrada estándar');
  });
  it('gives all three docs the same exact commands, opening the docs and llms.txt with them', () => {
    const commands = 'npm create @buffcore@latest my-app\ncd my-app\npnpm bootstrap\npnpm dev';
    for (const path of ['README.md', 'docs/README.md', 'llms.txt']) {
      const text = readFileSync(join(repo, path), 'utf8');
      const lines = text.split(/\r?\n/);
      // The published README puts what the reader approves and why first, then the quickstart.
      const opening = (path === 'README.md' ? lines : lines.slice(0, 25)).join('\n');
      expect(opening, path).toContain(commands);
      expect(text, path).toContain('npm create --yes @buffcore@latest my-app -- --json');
    }
  });

  it.each(['create', 'create-buffcore'])(
    'passes every argument and the exit status through the %s bin',
    (name) => {
      const cwd = folder();
      const wrapper = join(cwd, 'create.mjs');
      writeFileSync(wrapper, readFileSync(join(repo, `packages/${name}/bin/create.mjs`)));
      const cli = join(cwd, 'node_modules/@buffcore/cli');
      mkdirSync(join(cli, 'dist'), { recursive: true });
      mkdirSync(join(cli, 'bin'));
      writeFileSync(
        join(cli, 'package.json'),
        JSON.stringify({
          name: '@buffcore/cli',
          type: 'module',
          exports: './dist/index.js',
        }),
      );
      writeFileSync(join(cli, 'dist/index.js'), '');
      writeFileSync(
        join(cli, 'bin/ape.mjs'),
        'console.log(JSON.stringify(process.argv.slice(2))); process.exitCode = 2;',
      );
      const args = ['my-app', '--json', '--block', '46', '--here', '--example'];
      const result = spawnSync(process.execPath, [wrapper, ...args], { cwd, encoding: 'utf8' });
      expect(result.status).toBe(2);
      expect(result.stderr).toBe('');
      expect(JSON.parse(result.stdout)).toEqual(['create', ...args]);
    },
  );
});
