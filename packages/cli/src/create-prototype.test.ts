import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { member } from '../templates/product/prototype/data/member.ts';
import { seed } from '../templates/product/prototype/seeds.ts';
import { currentPerson, reduce, samplePassword } from '../templates/product/prototype/store.ts';
import { parseAgentsFile } from './commands/agents-file.ts';
import { create } from './commands/create.ts';
import { journeyRoleWarnings } from './commands/design/journey-roles.ts';

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The old placeholder's line, which no created file may hold. */
const PLACEHOLDER = 'This is where your first screen goes.';

/** `ape create demo` in an empty folder; answers a reader of its files. */
async function made(options: { example?: boolean } = {}) {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const target = mkdtempSync(join(tmpdir(), 'ape-prototype-'));
  dirs.push(target);
  vi.spyOn(process, 'cwd').mockReturnValue(target);
  await create('demo', { here: true, ...options });
  return {
    target,
    read: (path: string) => {
      const full = join(target, path);
      return existsSync(full) ? readFileSync(full, 'utf8') : null;
    },
  };
}

describe('ape create: the prototype', () => {
  it('provides a declared theme color example in the showcase', async () => {
    const { read } = await made();
    expect(read('design/showcase.ts')).toContain("'ThemeText'");
    expect(read('design/theme.ts')).toContain('tokenNames');
    expect(read('apps/app/src/prototype/views.ts')).toContain('ThemeTextShowcase');
    expect(read('apps/app/src/prototype/theme-text.tsx')).toContain('<Text color="BrandInk">');
  });

  it('copies the model and effort guidance, with the default for an omitted field, into the product', async () => {
    const { read } = await made();
    const agents = read('plan/agents.md') ?? '';
    expect(agents).toContain('`model` chooses the model per work');
    expect(agents).toContain("Omit a field to use the agent's default. Explicit `auto");
    expect(agents).toContain("Only main's committed file counts");
    expect(agents).toContain('# model: { planning: sonnet-5.5 }');
    expect(agents).toContain('# effort: { planning: high }');
    expect(parseAgentsFile(agents)).toEqual({ default: 'claude', work: {}, level: 'guide' });
  });

  it('writes the app at /prototype over its store, states and journeys', async () => {
    const { read } = await made();
    for (const path of [
      'prototype/store.ts',
      'prototype/seeds.ts',
      'prototype/journeys.ts',
      'prototype/home.tsx',
      'prototype/data/member.ts',
      'prototype/data/activity.ts',
      'prototype/view-data.ts',
      'apps/app/src/prototype/ActivityView.tsx',
      'apps/app/src/prototype/ActivityView.test.tsx',
      'apps/admin/src/prototype/index.test.tsx',
      'prototype/invariants.test.ts',
      'prototype/number-copy.test.ts',
      'apps/app/src/i18n/activity.en.ts',
      'apps/app/src/i18n/catalogs.gen.ts',
      'prototype/scenes.ts',
      'apps/app/src/prototype/home-route.tsx',
      'apps/app/src/prototype/views.ts',
      'apps/app/src/app/prototype.tsx',
      'apps/app/src/app/_scene.tsx',
      'apps/app/src/app/_layout.tsx',
      'apps/app/src/i18n/en.ts',
    ]) {
      const text = read(path);
      expect(text, path).not.toBeNull();
      expect(text ?? '', path).not.toMatch(/\{\{\w+\}\}/);
      expect(text ?? '', path).not.toContain(PLACEHOLDER);
    }

    const route = read('apps/app/src/app/prototype.tsx') ?? '';
    expect(route).toContain('__DEV__');
    expect(route).toContain("require('../prototype/home-route.tsx')");
    expect(route).toContain('<Redirect href="/" />');

    const scene = read('apps/app/src/app/_scene.tsx') ?? '';
    expect(scene).toContain('__DEV__');
    expect(scene).toContain("require('../prototype/scene.tsx')");

    const layout = read('apps/app/src/app/_layout.tsx') ?? '';
    expect(layout).toContain("pathname === '/_scene'");
    expect(layout).toContain("pathname === '/prototype'");

    const scenes = read('prototype/scenes.ts') ?? '';
    expect(scenes).toContain("key: 'home'");
    expect(scenes).toContain("view: 'HomeView'");
    expect(scenes).toContain("view: 'ActivityView'");
    expect(scenes).toContain("key: 'first-run'");

    const home = read('prototype/home.tsx') ?? '';
    expect(home).toContain('PrototypeHomeRoute');
    for (const view of ['HomeView', 'SettingsView', 'SignInView']) expect(home).toContain(view);

    const query = read('apps/app/src/prototype/home-route.tsx') ?? '';
    for (const param of ['embed', 'mode', 'locale', 'scale']) expect(query).toContain(param);

    expect(read('apps/app/src/i18n/en.ts')).toContain('Settings holds your language and display.');
    // English only: other languages come with `ape i18n add`.
    expect(read('apps/app/src/i18n/es.json')).toBeNull();
    expect(read('apps/app/src/i18n/activity.es.json')).toBeNull();
  }, 30_000);

  it('copies the app font files as binary and wires them into both entry points', async () => {
    const { target, read } = await made();
    for (const font of ['PublicSans', 'Nunito', 'IBMPlexMono']) {
      const path = `apps/app/assets/fonts/${font}.ttf`;
      const source = new URL(`../templates/product/${path}`, import.meta.url);
      const bytes = readFileSync(join(target, path));
      expect(bytes.readUInt32BE(0)).toBe(0x00010000);
      expect(bytes.equals(readFileSync(source))).toBe(true);
      expect(read('apps/app/src/fonts.ts')).toContain(`require('../assets/fonts/${font}.ttf')`);
    }
    expect(read('apps/app/src/shell.ts')).toContain('  fonts,');
    expect(read('apps/app/src/app/_layout.tsx')).toContain(
      '<PrototypeFonts>{stack}</PrototypeFonts>',
    );
  }, 30_000);

  it('places all three OFL notices in the Expo web export public directory', async () => {
    const { read } = await made();
    for (const font of ['PublicSans', 'Nunito', 'IBMPlexMono']) {
      const notice = read(`apps/app/public/assets/assets/fonts/${font}-LICENSE.txt`);
      expect(notice).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i);
    }
  }, 30_000);

  it("gives an --example product's English and Spanish app catalogs the same keys", async () => {
    const { target } = await made({ example: true });
    const en = join(target, 'apps', 'app', 'src', 'i18n', 'en.ts');
    const es = join(target, 'apps', 'app', 'src', 'i18n', 'es.json');
    const script = `
      const { readFileSync } = await import('node:fs');
      const en = (await import(${JSON.stringify(pathToFileURL(en).href)})).default;
      const es = JSON.parse(readFileSync(${JSON.stringify(es)}, 'utf8'));
      console.log(
        JSON.stringify({
          missing: Object.keys(en).filter((key) => !(key in es)),
          extra: Object.keys(es).filter((key) => !(key in en)),
        }),
      );
    `;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
    });
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({ missing: [], extra: [] });
  }, 30_000);

  it('gives every journey a role from its catalogs, so design check does not warn on day one', async () => {
    for (const example of [false, true]) {
      const { target, read } = await made({ example });
      expect(await journeyRoleWarnings(target)).toEqual([]);
      const roles = [...(read('prototype/journeys.ts') ?? '').matchAll(/role: '([^']+)'/g)];
      expect(roles.length).toBe(3);
      for (const [, key] of roles) {
        expect(read('apps/app/src/i18n/en.ts'), key).toContain(`'${key}'`);
        if (example) expect(read('apps/app/src/i18n/es.json'), key).toContain(`"${key}"`);
      }
    }
  }, 60_000);

  it("keeps the root's app-shell at the app's version", async () => {
    const { read } = await made();
    const version = (path: string) =>
      (JSON.parse(read(path) ?? '{}') as { dependencies?: Record<string, string> }).dependencies?.[
        '@buffcore/app-shell'
      ];
    expect(version('package.json')).toBe(version('apps/app/package.json'));
    expect(version('package.json')).toBeTruthy();
  }, 30_000);

  it('keeps the prototype working in an --example product', async () => {
    const { read } = await made({ example: true });
    const home = read('apps/app/src/screens/HomeView.tsx') ?? '';
    // The tasks module is the example's: the home shows its button only when the route passes it,
    // so the prototype's home (which has no tasks) renders.
    expect(home).toContain('onTasks?: () => void');
    expect(home).toContain("t('app.home.next')");
    const en = read('apps/app/src/i18n/en.ts') ?? '';
    for (const key of [
      'app.home.next',
      'prototype.state.signedOut',
      'prototype.journey.firstRun',
      'prototype.signIn.wrongPassword',
    ])
      expect(en, key).toContain(key);
    expect(read('apps/app/src/i18n/es.json')).toContain('prototype.signIn.wrongPassword');
    expect(read('apps/app/src/i18n/activity.en.ts')).toContain('prototype.activity.balance');
  }, 30_000);
});

describe('the template store', () => {
  it('signs in with the sample member, and says a wrong password is wrong', () => {
    const typed = reduce(seed('signed-out'), { type: 'email', email: member.email });
    const wrong = reduce(reduce(typed, { type: 'password', password: 'not-the-password' }), {
      type: 'sign-in-started',
    });
    expect(currentPerson(wrong)).toBeUndefined();
    expect(wrong.screen).toBe('sign-in');
    expect(wrong.signIn.error).toBe('wrong-password');

    const right = reduce(reduce(wrong, { type: 'password', password: samplePassword }), {
      type: 'sign-in-started',
    });
    expect(right.screen).toBe('home');
    expect(currentPerson(right)).toEqual(member);
    expect(right.signIn.error).toBeUndefined();
  });

  it('signs out to an empty form', () => {
    const out = reduce(seed('home'), { type: 'signed-out' });
    expect(out.screen).toBe('sign-in');
    expect(currentPerson(out)).toBeUndefined();
    expect(out.signIn.email).toBe('');
  });
});
