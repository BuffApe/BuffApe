// A language beyond English and Spanish reaches the app shell through its own loader file
// (`lang/<code>.ts`), loaded when someone picks it in the language choice (`useLocale`), and the
// app's bundle carries none of them at start.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { CONSOLE_LANGUAGES, coreLanguages, createI18n } from '@buffcore/i18n';
import { I18nProvider, useLocale } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('./lang/fr.ts', () => ({ default: { 'shell.signIn.title': 'Titre inventé' } }));

const { shellCatalog } = await import('./catalog.ts');
const { shellLanguages } = await import('./lang/index.ts');
const { SignInView } = await import('./SignInView.tsx');
const { configureThemes } = await import('./themes.ts');

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const noop = () => {};
const signIn = {
  step: 'password',
  email: 'kai@example.test',
  password: 'secret-long',
  code: '',
  onEmail: noop,
  onPassword: noop,
  onCode: noop,
  onSubmit: noop,
  onResend: noop,
  onBack: noop,
} as const;

/** The sign-in screen, and the setter the language choice calls (Settings, the saved language). */
function showSignIn() {
  const translator = createI18n({ catalogs: [shellCatalog] });
  let pick: (locale: string) => Promise<unknown> = async () => undefined;
  function Choice() {
    pick = useLocale().setLocale;
    return null;
  }
  render(
    <I18nProvider translator={translator} languages={[coreLanguages, shellLanguages]}>
      <Choice />
      <SignInView {...signIn} />
    </I18nProvider>,
  );
  return (locale: string) => act(() => pick(locale));
}

describe('the app shell in a language loaded on demand', () => {
  it('shows a screen in the language picked, English for the keys it lacks', async () => {
    const choose = showSignIn();
    expect(screen.getAllByText('Sign in').length).toBeGreaterThan(0);
    await choose('fr-CA');
    expect(await screen.findByText('Titre inventé')).toBeTruthy();
    expect(screen.getByText('Password')).toBeTruthy();
  });

  it('keeps English and Spanish as they were', async () => {
    const choose = showSignIn();
    await choose('es');
    expect(screen.queryByText('Titre inventé')).toBeNull();
    expect(screen.queryByText('Password')).toBeNull();
    await choose('en');
    expect(screen.getByText('Password')).toBeTruthy();
  });
});

// The bundle: from the app shell's entry and the extensions' app entries, no file of the seven
// languages is reachable through static imports, only through a loader's `import()`. Reads the
// source's import graph, so it holds for any bundler (as admin-shell's `start-imports.test.ts`).
const packages = resolve(import.meta.dirname, '../..');
const seven = CONSOLE_LANGUAGES.filter((code) => code !== 'en' && code !== 'es').join('|');
const pattern = new RegExp(`(^|[/.])(${seven})[.](ts|json)$`);
const languageFile = { test: (file: string) => pattern.test(file.split(sep).join('/')) };

function workspace(specifier: string): string | undefined {
  const [, name, sub] = specifier.match(/^@buffcore\/([\w-]+)(\/.+)?$/) ?? [];
  if (!name) return undefined;
  const manifest = join(packages, name, 'package.json');
  if (!existsSync(manifest)) return undefined;
  const exports = JSON.parse(readFileSync(manifest, 'utf8')).exports ?? {};
  const target = exports[`.${sub ?? ''}`];
  return typeof target === 'string' ? join(packages, name, target) : undefined;
}

function staticImports(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const statements = readFileSync(file, 'utf8').matchAll(
      /^(?:import|export)(?!\s+type\b)(?:[^'";]*?\bfrom)?\s*['"]([^'"]+)['"]/gm,
    );
    for (const [, specifier = ''] of statements) {
      const target = specifier.startsWith('.')
        ? resolve(dirname(file), specifier)
        : workspace(specifier);
      if (target && existsSync(target)) queue.push(target);
    }
  }
  return seen;
}

describe("the phone app's bundle at start", () => {
  const entries = [
    'app-shell/src/index.ts',
    'payments/src/app/index.ts',
    'waitlist/src/app/index.ts',
    'feedback/src/app/index.ts',
  ];
  for (const entry of entries) {
    it(`reaches no file of the seven languages from ${entry}`, () => {
      const files = [...staticImports(join(packages, entry))];
      expect(files.length).toBeGreaterThan(entry.startsWith('app-shell') ? 50 : 3);
      expect(files.filter((file) => languageFile.test(file))).toEqual([]);
    });
  }

  it('would see one reached statically', () => {
    const core = [...staticImports(join(packages, 'i18n/src/core.ts'))];
    expect(core.some((file) => languageFile.test(file))).toBe(true);
  });
});
