import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextSteps, registryLine } from './commands/create.ts';
import { createTranslator, nextCommands } from './commands/create-steps.ts';

const offer =
  '\n\nYour product’s .mcp.json already runs ape mcp.\nYour product already has its agent skills in .claude/skills.';

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function useLocale(locale: string) {
  const options = new Intl.NumberFormat().resolvedOptions();
  vi.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockReturnValue({ ...options, locale });
}

const local = {
  en: [
    'Your product’s .mcp.json already runs ape mcp.',
    'Your product already has its agent skills in .claude/skills.',
  ],
  es: [
    'El archivo .mcp.json de tu producto ya ejecuta ape mcp.',
    'Tu producto ya tiene sus habilidades de agentes en .claude/skills.',
  ],
} as const;

/** Compile the next-step printer as installed JavaScript, resolving workspace dependencies locally. */
function packagedSteps(locale: string, repository = '') {
  const dir = mkdtempSync(fileURLToPath(new URL('../.fu44-', import.meta.url)));
  dirs.push(dir);
  const entry = fileURLToPath(new URL('./commands/create-steps.ts', import.meta.url));
  const outfile = resolve(dir, 'steps.mjs');
  buildSync({
    stdin: { contents: `export { nextSteps } from ${JSON.stringify(entry)};`, resolveDir: dir },
    outfile,
    bundle: true,
    packages: 'external',
    platform: 'node',
    format: 'esm',
    target: 'node24',
  });
  const result = spawnSync(
    process.execPath,
    [
      '--import=tsx',
      '--input-type=module',
      '-e',
      `
    import { nextSteps } from ${JSON.stringify(pathToFileURL(outfile).href)};
    const options = new Intl.NumberFormat().resolvedOptions();
    Intl.NumberFormat.prototype.resolvedOptions = () => ({ ...options, locale: ${JSON.stringify(locale)} });
    console.log(nextSteps('shop', false, ${JSON.stringify(repository)}));
  `,
    ],
    { encoding: 'utf8', timeout: 20_000 },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return result.stdout.trim();
}

describe('ape create: the registry it came from', () => {
  it("names a private registry for @buffcore in the product's .npmrc", () => {
    expect(registryLine('http://192.0.2.10:4873\n')).toBe(
      '@buffcore:registry=http://192.0.2.10:4873/\n',
    );
    expect(registryLine('https://npm.example.com/buffcore/')).toBe(
      '@buffcore:registry=https://npm.example.com/buffcore/\n',
    );
  });

  it("writes nothing for npm's public registry or none", () => {
    expect(registryLine('https://registry.npmjs.org/')).toBeNull();
    expect(registryLine('undefined\n')).toBeNull();
    expect(registryLine('')).toBeNull();
  });
});

describe('ape create: what to run next', () => {
  it('is bootstrap for an installed CLI, in the new folder unless --here', () => {
    // Enabling the assistant is a hint after the commands, never one an agent runs in order.
    const hint =
      '\n\nOptional: `pnpm ape enable assistant` turns on the console’s in-app assistant (it brings ai and automation; asks need an AI key).';
    const folder = `\n\n${createTranslator.t('en', 'create.referenceFolder', {
      folder: '../<folder>',
      snippet: '{"permissions":{"additionalDirectories":["../<folder>"]}}',
    })}`;
    expect(nextSteps('shop', false)).toBe(
      `Next:\ncd shop\npnpm bootstrap\npnpm dev${hint}${folder}${offer}`,
    );
    expect(nextSteps(null, false)).toBe(`Next:\npnpm bootstrap\npnpm dev${hint}${folder}${offer}`);
  });

  it.each(['en', 'es'] as const)('uses the existing local setup before reveal in %s', (locale) => {
    useLocale(locale);
    for (const output of [
      nextSteps('shop', false),
      nextSteps('shop', true),
      packagedSteps(locale),
    ]) {
      expect(output).toContain(local[locale].join('\n'));
      expect(output).not.toContain('/plugin');
      expect(output).not.toContain('the BuffCore repository');
      expect(output).not.toContain('el repositorio de BuffCore');
    }
  });

  it.each(['en', 'es'] as const)(
    'preserves exact supplied repository commands and other steps in %s',
    (locale) => {
      useLocale(locale);
      const repository = 'https://example.test/founder/core.git';
      const plugin = createTranslator.t(locale, 'create.plugin', {
        repository,
        plugin: 'buffcore@buffcore',
      });
      for (const fromCheckout of [false, true]) {
        const before = nextSteps('shop', fromCheckout);
        const after = nextSteps('shop', fromCheckout, repository);
        expect(after).toBe(before.replace(local[locale][1], plugin));
        expect(after.split('\n').slice(-2)).toEqual([
          `/plugin marketplace add ${repository}`,
          '/plugin install buffcore@buffcore',
        ]);
      }
      expect(packagedSteps(locale, repository)).toBe(nextSteps('shop', false, repository));
    },
  );

  it("links BuffCore's checkout first when the CLI runs from its source", () => {
    const commands = nextCommands('shop', true);
    expect(commands).toHaveLength(4);
    expect(commands[1]).toContain('APE_BUFFCORE_PATH = decodeURIComponent(');
    expect(commands[1]).toContain("'link'");
    expect(nextSteps('shop', true).startsWith(['Next:', ...commands].join('\n'))).toBe(true);
  });

  it('shows a plain source link for an ordinary sibling checkout', () => {
    vi.stubEnv('APE_BUFFCORE_PATH', undefined);
    const root = resolve('BuffCore');
    expect(nextCommands('shop', true, root)).toEqual([
      'cd shop',
      `node ${resolve(root, 'packages/cli/bin/ape.mjs')} link`,
      'pnpm bootstrap',
      'pnpm dev',
    ]);
  });

  it('keeps the portable command for a checkout path containing spaces', () => {
    const root = resolve('a checkout', 'BuffCore');
    vi.stubEnv('APE_BUFFCORE_PATH', root);
    expect(nextCommands(null, true, root)[0]).toContain('decodeURIComponent(');
    expect(nextCommands(null, true, root)[0]).toContain(encodeURIComponent(root));
  });
});
