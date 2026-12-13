import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runUpgrade, shellSteps, type UpgradeSteps, upgrade } from './commands/upgrade.ts';
import { resetUsageSender } from './usage.ts';
import { setUsage } from './usage-actions.ts';
import { readLog } from './usage-log.ts';

// The real steps spawn pnpm; here they only record what they would run.
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawnSync: vi.fn(() => ({ status: 0 })),
}));

// A temporary product, never an install: the steps that would touch the network or a database are
// stubs, and the parts that decide (which files change, what is refused, which notes print) run.

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.mocked(spawnSync)
    .mockReset()
    .mockReturnValue({ status: 0 } as ReturnType<typeof spawnSync>);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ROOT_PACKAGE = `{
  "name": "demo",
  "private": true,
  "devDependencies": {
    "@buffcore/cli": "0.4.0",
    "@buffcore/config": "0.4.0",
    "typescript": "7.0.2"
  }
}
`;
// An inline array and a nested "@buffcore" mention, as Biome writes them: the upgrade changes
// the versions and nothing else in the file.
const API_PACKAGE = `{
  "name": "demo-api",
  "keywords": ["a", "b"],
  "dependencies": {
    "@buffcore/server": "0.4.0",
    "@buffcore/i18n": "0.1.0",
    "@buffcore/db": "^0.4.0",
    "zod": "4.6.5"
  }
}
`;
const CONFIG = `const defineProduct = (config: object) => config;

export default defineProduct({
  name: 'demo',
  buffcore: '0.4.0',
  platforms: ['web'],
  locales: ['en'],
  features: ['ai', 'profiles'],
});
`;

const CHANGELOG = `# Changelog

## v0.6.0 (in progress)

### Upgrade notes

**Routes**

1. A route needs a name.

**\`devices\`**

1. Devices need a PIN.

## v0.5.0 (2026-10-14)

### Upgrade notes

**\`ai\`**

1. The AI thing.

## v0.4.0 (2026-10-13)

### Upgrade notes

**\`ai\`**

1. Already handled.
`;

/** A product at 0.4.0 with a workspace of apps, and a worktree of its own inside .ape/wt. */
function product(extra: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-upgrade-'));
  dirs.push(root);
  const files: Record<string, string> = {
    'package.json': ROOT_PACKAGE,
    'pnpm-workspace.yaml': 'packages:\n  - apps/*\n  - packages/*\n',
    'pnpm-lock.yaml': 'the lockfile at 0.4.0',
    'buffcore.config.ts': CONFIG,
    'apps/api/package.json': API_PACKAGE,
    'apps/app/package.json': '{\n  "dependencies": {\n    "@buffcore/ui": "0.4.0"\n  }\n}\n',
    '.ape/wt/old/package.json': '{\n  "dependencies": {\n    "@buffcore/server": "0.4.0"\n  }\n}\n',
    ...extra,
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

const read = (root: string, file: string) => readFileSync(join(root, file), 'utf8');

/** `install` puts the new release's changelog where pnpm would; command spawns are mocked. */
function stubs(
  options: {
    changelog?: string;
    /** The release's skills: `ape-x/SKILL.md` → text. */
    skills?: Record<string, string>;
    installFails?: boolean;
    restore?: boolean;
    devRunning?: boolean;
    /** What the installed release's own `ape` prints for the notes; none: it can't. */
    notes?: string;
    servicesUp?: boolean | null;
    migrate?: boolean;
    test?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const steps: UpgradeSteps = {
    refuseWhileDev(_root, what) {
      if (options.devRunning) throw new Error(`ape dev is running: stop it first (ape ${what})`);
    },
    install(root) {
      calls.push('install');
      if (options.installFails) {
        // pnpm rewrites the lockfile before it fails midway.
        writeFileSync(join(root, 'pnpm-lock.yaml'), 'half written');
        throw new Error('pnpm install failed');
      }
      const cli = join(root, 'node_modules', '@buffcore', 'cli');
      const files: Record<string, string> = {
        ...(options.changelog ? { 'CHANGELOG.md': options.changelog } : {}),
        ...Object.fromEntries(
          Object.entries(options.skills ?? {}).map(([f, text]) => [`skills/${f}`, text]),
        ),
      };
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(cli, file)), { recursive: true });
        writeFileSync(join(cli, file), text);
      }
    },
    restore() {
      calls.push('restore');
      return options.restore ?? true;
    },
    notes: () => options.notes ?? null,
    async servicesUp() {
      calls.push('services');
      return options.servicesUp ?? null;
    },
    migrate() {
      calls.push('migrate');
      return options.migrate ?? true;
    },
    test() {
      calls.push('test');
      return options.test ?? true;
    },
  };
  return { calls, steps };
}

/** Everything the command printed, with the order kept. */
function printed() {
  const lines: string[] = [];
  const add = (...args: unknown[]) => void lines.push(args.join(' '));
  vi.spyOn(console, 'log').mockImplementation(add);
  vi.spyOn(console, 'error').mockImplementation(add);
  return () => lines.join('\n');
}

describe('ape upgrade: the files', () => {
  it('sets every @buffcore/* version in each package.json and the pin, and nothing else', async () => {
    printed();
    const root = product();
    await runUpgrade(root, '0.6.0', stubs().steps);
    expect(read(root, 'package.json')).toBe(ROOT_PACKAGE.replaceAll('0.4.0', '0.6.0'));
    // The stale 0.1.0 and the caret range become the release too; the inline array stays inline.
    expect(read(root, 'apps/api/package.json')).toBe(
      API_PACKAGE.replace('"@buffcore/server": "0.4.0"', '"@buffcore/server": "0.6.0"')
        .replace('0.1.0', '0.6.0')
        .replace('^0.4.0', '0.6.0'),
    );
    expect(read(root, 'apps/app/package.json')).toContain('"@buffcore/ui": "0.6.0"');
    expect(read(root, 'buffcore.config.ts')).toBe(
      CONFIG.replace("buffcore: '0.4.0'", "buffcore: '0.6.0'"),
    );
  });

  it('accepts the tag name, and refuses what is not a release', async () => {
    printed();
    const root = product();
    await runUpgrade(root, 'v0.5.0', stubs().steps);
    expect(read(root, 'buffcore.config.ts')).toContain("buffcore: '0.5.0'");
    for (const bad of ['0.6', 'latest', '^0.6.0', '']) {
      await expect(runUpgrade(root, bad, stubs().steps)).rejects.toThrow(/not a release/);
    }
  });

  it('keeps the links, and says to unlink before committing', async () => {
    const out = printed();
    const linked = JSON.stringify(
      {
        name: 'demo',
        devDependencies: { '@buffcore/cli': '0.4.0' },
        pnpm: {
          overrides: {
            '@buffcore/cli': 'link:../BuffCore/packages/cli',
            '@buffcore/server': 'link:../BuffCore/packages/server',
          },
        },
      },
      null,
      2,
    );
    const root = product({ 'package.json': linked });
    await runUpgrade(root, '0.6.0', stubs().steps);
    const after = JSON.parse(read(root, 'package.json'));
    expect(after.devDependencies['@buffcore/cli']).toBe('0.6.0');
    expect(after.pnpm.overrides).toEqual({
      '@buffcore/cli': 'link:../BuffCore/packages/cli',
      '@buffcore/server': 'link:../BuffCore/packages/server',
    });
    expect(out()).toMatch(/Kept the links.*ape unlink/);
  });

  it("leaves a worktree inside the product, which isn't in its workspace, alone", async () => {
    printed();
    const root = product();
    const before = read(root, '.ape/wt/old/package.json');
    await runUpgrade(root, '0.6.0', stubs().steps);
    expect(read(root, '.ape/wt/old/package.json')).toBe(before);
  });

  it('refuses outside a product', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ape-upgrade-'));
    dirs.push(root);
    await expect(runUpgrade(root, '0.6.0', stubs().steps)).rejects.toThrow(/No buffcore.config.ts/);
  });
});

describe('ape upgrade: going down', () => {
  it('refuses a release below the pin, before it changes a file or runs a step', async () => {
    const root = product({ 'buffcore.config.ts': CONFIG.replace('0.4.0', '0.6.0') });
    const { calls, steps } = stubs();
    await expect(runUpgrade(root, '0.5.0', steps)).rejects.toThrow(
      /only goes up.*already on 0.6.0/,
    );
    expect(calls).toEqual([]);
    expect(read(root, 'package.json')).toBe(ROOT_PACKAGE);
    expect(read(root, 'buffcore.config.ts')).toContain("buffcore: '0.6.0'");
  });

  it('refuses a release below a package that is already ahead of the pin', async () => {
    const root = product({
      'apps/app/package.json': '{"dependencies": {"@buffcore/ui": "0.6.0"}}',
    });
    await expect(runUpgrade(root, '0.5.0', stubs().steps)).rejects.toThrow(/already on 0.6.0/);
    expect(read(root, 'apps/api/package.json')).toBe(API_PACKAGE);
  });

  it('lets the same release through, to line up what drifted and to run the steps again', async () => {
    const out = printed();
    const root = product();
    const { calls, steps } = stubs({ changelog: CHANGELOG });
    expect(await runUpgrade(root, '0.4.0', steps)).toBe(true);
    expect(read(root, 'apps/api/package.json')).toContain('"@buffcore/i18n": "0.4.0"');
    expect(calls).toEqual(['install', 'services', 'migrate', 'test']);
    expect(out()).not.toContain('The AI thing');
  });
});

describe('ape upgrade: the install', () => {
  it.each([
    [
      'en_US.UTF-8',
      'pnpm may print missing-peer warnings for optional peers (the lab registry drops that metadata), and Expo may say an update is available: both are known and need no action. Any other warning or error is not expected: look at it. The upgrade stops and says so if something it checked fails.',
    ],
    [
      'es_ES.UTF-8',
      'pnpm puede mostrar advertencias de dependencias pares opcionales que faltan (el registro del laboratorio no guarda ese dato), y Expo puede indicar que hay una actualización disponible: ambas son conocidas y no requieren ninguna acción. Cualquier otra advertencia o error no es esperado: revísalo. La actualización se detiene y lo indica si falla alguna comprobación.',
    ],
  ])(
    'explains expected notices once, only after a successful install (%s)',
    async (locale, notice) => {
      vi.stubEnv('LC_ALL', locale);
      const out = printed();
      const { steps } = stubs();
      const install = steps.install;
      steps.install = (root) => {
        console.log('pnpm: missing peer example');
        install(root);
        console.log('pnpm: install finished');
      };
      expect(await runUpgrade(product(), '0.6.0', steps)).toBe(true);
      expect(out().split('\n').slice(0, 3)).toEqual([
        'pnpm: missing peer example',
        'pnpm: install finished',
        notice,
      ]);
      expect(
        out()
          .split('\n')
          .filter((line) => line === notice),
      ).toEqual([notice]);

      const failed = printed();
      const { steps: failedSteps, calls } = stubs({ installFails: true });
      await expect(runUpgrade(product(), '0.6.0', failedSteps)).rejects.toThrow(
        'pnpm install failed',
      );
      expect(calls).toEqual(['install', 'restore']);
      expect(failed()).toBe(
        'pnpm install failed. The files are back as they were; now pnpm install --frozen-lockfile.',
      );
    },
  );

  it('puts every file back when the install fails, reinstalls to match, and runs nothing after it', async () => {
    printed();
    const root = product();
    const { calls, steps } = stubs({ installFails: true });
    await expect(runUpgrade(root, '0.6.0', steps)).rejects.toThrow(
      /pnpm install failed.*Nothing was changed.*--frozen-lockfile put node_modules back/,
    );
    expect(calls).toEqual(['install', 'restore']);
    expect(read(root, 'package.json')).toBe(ROOT_PACKAGE);
    expect(read(root, 'apps/api/package.json')).toBe(API_PACKAGE);
    expect(read(root, 'buffcore.config.ts')).toBe(CONFIG);
    expect(read(root, 'pnpm-lock.yaml')).toBe('the lockfile at 0.4.0');
  });

  it('says so when the reinstall fails too', async () => {
    printed();
    const { steps } = stubs({ installFails: true, restore: false });
    await expect(runUpgrade(product(), '0.6.0', steps)).rejects.toThrow(
      /files are back.*--frozen-lockfile failed too: run it yourself/,
    );
  });

  it('refuses while ape dev runs, before any file changes', async () => {
    printed();
    const root = product();
    const { calls, steps } = stubs({ devRunning: true });
    await expect(runUpgrade(root, '0.6.0', steps)).rejects.toThrow(
      /ape dev is running: stop it first \(ape upgrade --to 0.6.0\)/,
    );
    expect(calls).toEqual([]);
    expect(read(root, 'package.json')).toBe(ROOT_PACKAGE);
  });
});

describe('ape upgrade: after the install', () => {
  it('prints the notes of the new release, for the features that are on, before it migrates', async () => {
    const out = printed();
    const root = product();
    let seenBeforeMigrate = '';
    const { steps } = stubs({ changelog: CHANGELOG });
    const migrate = steps.migrate;
    steps.migrate = (r) => {
      seenBeforeMigrate = out();
      return migrate(r);
    };
    expect(await runUpgrade(root, '0.6.0', steps)).toBe(true);
    // 0.5.0 and 0.6.0 are crossed, 0.4.0 (the pin) is not; `ai` is on, `devices` is not.
    expect(seenBeforeMigrate).toContain('A route needs a name');
    expect(seenBeforeMigrate).toContain('The AI thing');
    expect(seenBeforeMigrate).not.toContain('Already handled');
    expect(seenBeforeMigrate).not.toContain('Devices need a PIN');
    expect(seenBeforeMigrate).toContain(
      'Left out, because their features are off: `devices` (v0.6.0)',
    );
    expect(out()).toContain('Upgraded from 0.4.0 to 0.6.0');
  });

  it("prints the notes the installed release's own ape reads, when it can", async () => {
    const out = printed();
    const { steps } = stubs({ changelog: CHANGELOG, notes: 'The new reader read these.' });
    expect(await runUpgrade(product(), '0.6.0', steps)).toBe(true);
    expect(out()).toContain('The new reader read these.');
    expect(out()).not.toContain('A route needs a name');
  });

  it('--notes-from prints only the notes, what an older ape upgrade asks the new one for', async () => {
    const out = printed();
    const root = product({ 'node_modules/@buffcore/cli/CHANGELOG.md': CHANGELOG });
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    await upgrade({ to: '0.6.0', notesFrom: 'v0.4.0' });
    expect(out()).toContain('A route needs a name');
    expect(read(root, 'buffcore.config.ts')).toBe(CONFIG);
  });

  it.each([
    ["['@buffcore/']", true, ''],
    ["['@buffcore/', 'packages/ui/']", true, ''],
    ["['@buffcore/', 'packages/ui/', 'packages/app-shell/']", false, ''],
    ["['@buffcore/', /* ] */ 'packages/ui/', 'packages/app-shell/']", false, ''],
    ['paths', true, "const paths = ['@buffcore/'];\n"],
    [
      'paths',
      false,
      "const paths = ['@buffcore/', // ]\n'packages/ui/', 'packages/app-shell/'];\n",
    ],
    [
      'paths',
      true,
      "const paths = ['@buffcore/']; // autoProcessPaths: ['packages/ui/', 'packages/app-shell/']\n",
    ],
  ])(
    'warns without blocking when the app has autoProcessPaths %s',
    async (paths, warn, prelude) => {
      const out = printed();
      const root = product({
        'apps/app/babel.config.cjs': `${prelude}module.exports = { plugins: [['react-native-unistyles/plugin', { autoProcessPaths: ${paths} }]] };`,
        'node_modules/@buffcore/cli/CHANGELOG.md': CHANGELOG,
      });
      vi.spyOn(process, 'cwd').mockReturnValue(root);
      await upgrade({ to: '0.6.0', notesFrom: '0.4.0' });
      const warning = out()
        .split('\n')
        .filter((line) => line.includes('autoProcessPaths'));
      expect(warning).toHaveLength(warn ? 1 : 0);
      if (warn) expect(warning[0]).toMatch(/packages\/ui\/.*packages\/app-shell\//);
    },
  );

  it('says so when no changelog came with the new CLI, and goes on', async () => {
    const out = printed();
    const { calls, steps } = stubs();
    expect(await runUpgrade(product(), '0.6.0', steps)).toBe(true);
    expect(out()).toMatch(
      /No CHANGELOG.md came with the installed @buffcore\/cli.*v0.4.0 to v0.6.0/,
    );
    expect(calls).toEqual(['install', 'services', 'migrate', 'test']);
  });

  it("replaces BuffCore's skills with the release's and names each change, leaving the product's own", async () => {
    const out = printed();
    const root = product({
      '.claude/skills/ape-add-module/SKILL.md': 'old steps',
      '.claude/skills/ape-add-module/notes.md': 'an extra file the release dropped',
      '.claude/skills/ape-migration/SKILL.md': 'same',
      '.claude/skills/ape-gone/SKILL.md': 'no longer in the release',
      '.claude/skills/our-deploy/SKILL.md': "the product's own",
      '.agents/skills/ape-gone/SKILL.md': 'no longer in the release',
      '.agents/skills/ape-migration/SKILL.md': 'an old copy',
      '.agents/skills/our-agents/SKILL.md': "the product's own copy",
    });
    const skills = {
      'ape-add-module/SKILL.md': 'new steps',
      'ape-migration/SKILL.md': 'same',
      'ape-new/SKILL.md': 'a new skill',
    };
    expect(await runUpgrade(root, '0.6.0', stubs({ skills }).steps)).toBe(true);
    expect(out()).toContain(
      "BuffCore's skills in .claude/skills are the release's: changed ape-add-module; added ape-new; removed ape-gone.",
    );
    const folder = join(root, '.claude', 'skills');
    expect(readdirSync(folder).sort()).toEqual([
      'ape-add-module',
      'ape-migration',
      'ape-new',
      'our-deploy',
    ]);
    expect(readdirSync(join(folder, 'ape-add-module'))).toEqual(['SKILL.md']);
    expect(read(root, '.claude/skills/ape-add-module/SKILL.md')).toBe('new steps');
    expect(read(root, '.claude/skills/our-deploy/SKILL.md')).toBe("the product's own");
    // Every agent that loads .agents/skills gets a byte-equal copy; a gone skill's copy goes.
    expect(readdirSync(join(root, '.agents', 'skills')).sort()).toEqual([
      'ape-add-module',
      'ape-migration',
      'ape-new',
      'our-agents',
    ]);
    expect(read(root, '.agents/skills/ape-add-module/SKILL.md')).toBe('new steps');
    expect(read(root, '.agents/skills/ape-migration/SKILL.md')).toBe('same');
    expect(read(root, '.agents/skills/our-agents/SKILL.md')).toBe("the product's own copy");

    // Run again: nothing to change.
    await runUpgrade(root, '0.6.0', stubs({ skills }).steps);
    expect(out()).toContain("BuffCore's skills in .claude/skills were already the release's.");
  });

  it("carries a skill's references folder into the product, and a changed reference counts as a change", async () => {
    const out = printed();
    const root = product({
      '.claude/skills/ape-prototype/SKILL.md': 'steps',
      '.claude/skills/ape-prototype/references/comp.md': 'old comp',
    });
    const skills = {
      'ape-prototype/SKILL.md': 'steps',
      'ape-prototype/references/comp.md': 'new comp',
      'ape-prototype/references/deep/snapshot.md': 'the floor',
    };
    expect(await runUpgrade(root, '0.6.0', stubs({ skills }).steps)).toBe(true);
    expect(out()).toContain("the release's: changed ape-prototype.");
    expect(read(root, '.claude/skills/ape-prototype/references/comp.md')).toBe('new comp');
    expect(read(root, '.claude/skills/ape-prototype/references/deep/snapshot.md')).toBe(
      'the floor',
    );
  });

  it("lists the release's skills in the product's AGENTS.md for agents that read only that, leaving the rest of it", async () => {
    const out = printed();
    const root = product({
      'AGENTS.md': '# Rules\n\nOurs.\n',
      '.claude/skills/ape-add-module/SKILL.md': 'old steps',
      '.claude/skills/our-deploy/SKILL.md': '---\nname: our-deploy\ndescription: "Ours."\n---\n',
    });
    const skills = {
      'ape-add-module/SKILL.md': '---\nname: ape-add-module\ndescription: "Add a module."\n---\n',
      'ape-new/SKILL.md': '---\nname: ape-new\ndescription: "Do the new thing."\n---\n',
    };
    await runUpgrade(root, '0.6.0', stubs({ skills }).steps);
    expect(out()).toContain('AGENTS.md now lists them.');
    const agents = read(root, 'AGENTS.md');
    expect(agents.startsWith('# Rules\n\nOurs.\n')).toBe(true);
    expect(agents).toContain(
      '- `ape-add-module`: Add a module. (`.claude/skills/ape-add-module/SKILL.md`)',
    );
    expect(agents).toContain('- `ape-new`: Do the new thing. (`.claude/skills/ape-new/SKILL.md`)');
    expect(agents).not.toContain('our-deploy');

    // The next release rewords a skill: the list follows it. A run with nothing new leaves the file.
    await runUpgrade(root, '0.6.0', stubs({ skills }).steps);
    expect(read(root, 'AGENTS.md')).toBe(agents);
    const reworded = {
      ...skills,
      'ape-new/SKILL.md': '---\nname: ape-new\ndescription: "Do it differently."\n---\n',
    };
    await runUpgrade(root, '0.6.0', stubs({ skills: reworded }).steps);
    expect(out()).toContain("AGENTS.md's list of them is refreshed.");
    expect(read(root, 'AGENTS.md')).toContain('Do it differently.');
  });

  it('says so when no skills came with the new CLI, and leaves them', async () => {
    const out = printed();
    const root = product({ '.claude/skills/ape-add-module/SKILL.md': 'old steps' });
    expect(await runUpgrade(root, '0.6.0', stubs().steps)).toBe(true);
    expect(out()).toContain('No skills came with the installed @buffcore/cli');
    expect(read(root, '.claude/skills/ape-add-module/SKILL.md')).toBe('old steps');
  });

  it('stops at a failed migration without running the tests', async () => {
    const out = printed();
    const { calls, steps } = stubs({ migrate: false });
    expect(await runUpgrade(product(), '0.6.0', steps)).toBe(false);
    expect(calls).toEqual(['install', 'services', 'migrate']);
    expect(out()).toContain(
      'Stopped: pnpm ape migrate failed. Fix it (is the database up?), then run pnpm ape migrate and pnpm test.',
    );
  });

  it('keeps the upgrade when the tests fail, and says to fix them', async () => {
    const out = printed();
    const root = product();
    expect(await runUpgrade(root, '0.6.0', stubs({ test: false }).steps)).toBe(false);
    expect(read(root, 'buffcore.config.ts')).toContain("buffcore: '0.6.0'");
    expect(out()).toContain('The tests fail');
    expect(out()).not.toContain('Upgraded from');
  });
});

describe('ape upgrade: the real steps', () => {
  const spawned = () =>
    vi.mocked(spawnSync).mock.calls.map((c) => [c[0], (c[1] as unknown as { cwd: string }).cwd]);

  it.each([
    {
      name: 'with a services script',
      scripts: { 'services:up': 'start-local-services' },
      failedCommand: null,
      commands: ['pnpm services:up', 'pnpm ape migrate', 'pnpm test'],
      message: null,
    },
    {
      name: 'with a services script and a failed migration',
      scripts: { 'services:up': 'start-local-services' },
      failedCommand: 'pnpm ape migrate',
      commands: ['pnpm services:up', 'pnpm ape migrate'],
      message:
        'Stopped: pnpm ape migrate failed. Fix it (is the database up? pnpm services:up), then run pnpm ape migrate and pnpm test.',
    },
    {
      name: 'without a services script and with a failed migration',
      scripts: { test: 'vitest' },
      failedCommand: 'pnpm ape migrate',
      commands: ['pnpm ape migrate'],
      message:
        'Stopped: pnpm ape migrate failed. Fix it (is the database up?), then run pnpm ape migrate and pnpm test.',
    },
    {
      name: 'with failed services',
      scripts: { 'services:up': 'start-local-services' },
      failedCommand: 'pnpm services:up',
      commands: ['pnpm services:up'],
      message:
        'Stopped: pnpm services:up failed. Start the services it starts, then run pnpm services:up, pnpm ape migrate and pnpm test.',
    },
  ])('services regression: $name', async ({ scripts, failedCommand, commands, message }) => {
    const out = printed();
    const root = product({
      'package.json': JSON.stringify({ ...JSON.parse(ROOT_PACKAGE), scripts }),
    });
    const steps = {
      ...stubs().steps,
      servicesUp: shellSteps.servicesUp,
      migrate: shellSteps.migrate,
      test: shellSteps.test,
    };
    vi.mocked(spawnSync).mockClear();
    vi.mocked(spawnSync).mockImplementation(
      (command) => ({ status: command === failedCommand ? 1 : 0 }) as ReturnType<typeof spawnSync>,
    );
    expect(await runUpgrade(root, '0.6.0', steps)).toBe(failedCommand === null);
    expect(spawned()).toEqual(commands.map((command) => [command, root]));
    expect(
      out()
        .split('\n')
        .filter((line) => line.startsWith('Stopped:')),
    ).toEqual(message ? [message] : []);
  });

  it("run as the product's own commands in its folder, so the new release migrates and tests", () => {
    vi.mocked(spawnSync).mockClear();
    shellSteps.install('/product');
    expect(shellSteps.migrate('/product')).toBe(true);
    expect(shellSteps.test('/product')).toBe(true);
    // The lockfile changes with the versions, so the install can't be frozen as CI's is.
    expect(spawned()).toEqual([
      ['pnpm install --no-frozen-lockfile', '/product'],
      ['pnpm ape migrate', '/product'],
      ['pnpm test', '/product'],
    ]);
  });

  it.each(['turbo run test --filter=api --concurrency=1', 'vitest run'])(
    'runs the custom test script %s as written',
    (test) => {
      const root = product({ 'package.json': JSON.stringify({ scripts: { test } }) });
      expect(shellSteps.test(root)).toBe(true);
      expect(spawned()).toEqual([['pnpm test', root]]);
      expect(vi.mocked(spawnSync).mock.lastCall?.[1]).toMatchObject({
        cwd: root,
        env: undefined,
      });
    },
  );

  it('fail by the exit code: an install throws, a migration or the tests answer false', () => {
    vi.mocked(spawnSync).mockReturnValue({ status: 1 } as ReturnType<typeof spawnSync>);
    expect(() => shellSteps.install('/product')).toThrow('pnpm install failed');
    expect(shellSteps.migrate('/product')).toBe(false);
    expect(shellSteps.test('/product')).toBe(false);
    expect(shellSteps.restore('/product')).toBe(false);
    vi.mocked(spawnSync).mockReturnValue({ status: 0 } as ReturnType<typeof spawnSync>);
  });

  it('reinstall from the lockfile, frozen, after a failed install', () => {
    vi.mocked(spawnSync).mockClear();
    expect(shellSteps.restore('/product')).toBe(true);
    expect(spawned()).toEqual([['pnpm install --frozen-lockfile', '/product']]);
  });

  it("read the notes with the installed release's ape, or none when it can't (before v0.7.3)", () => {
    vi.mocked(spawnSync).mockClear();
    const answer = (status: number, stdout: string) =>
      vi.mocked(spawnSync).mockReturnValueOnce({ status, stdout } as ReturnType<typeof spawnSync>);
    answer(0, '## v0.6.0\n\nA note.\n');
    expect(shellSteps.notes('/product', '0.4.0', '0.6.0')).toBe('## v0.6.0\n\nA note.');
    expect(spawned()).toEqual([
      ['pnpm exec ape upgrade --to 0.6.0 --notes-from 0.4.0', '/product'],
    ]);
    answer(1, "error: unknown option '--notes-from'");
    expect(shellSteps.notes('/product', '0.4.0', '0.6.0')).toBeNull();
  });
});

describe.each(['on', 'off'] as const)('ape upgrade: usage %s', (answer) => {
  it('records upgrade_finished with from, to and ok only when sharing is on', async () => {
    const home = mkdtempSync(join(tmpdir(), 'ape-upgrade-usage-'));
    dirs.push(home);
    vi.stubEnv('APE_CONFIG_HOME', home);
    vi.stubEnv('APE_COMMUNITY_URL', 'http://127.0.0.1:9');
    for (const name of ['CI', 'DO_NOT_TRACK', 'APE_USAGE', 'APE_SURFACE']) vi.stubEnv(name, '');
    setUsage(answer, home);
    printed();
    const ok = await runUpgrade(product(), '0.6.0', stubs().steps);
    resetUsageSender();
    expect(readLog(home).map(({ name, props }) => ({ name, ...props }))).toEqual(
      answer === 'on'
        ? [{ name: 'upgrade_finished', surface: 'terminal', from: '0.4.0', to: '0.6.0', ok }]
        : [],
    );
  });
});
