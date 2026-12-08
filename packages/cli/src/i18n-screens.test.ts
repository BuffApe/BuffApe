import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { screenReport, screenSurfaces } from './commands/i18n-screens.ts';
import { findRoot } from './project.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A product folder holding these files. */
function product(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-screens-'));
  dirs.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

describe("ape i18n check: the screens' strings", () => {
  it('fails on a screen string written only in English, and on a key no catalog defines', async () => {
    const root = product({
      'apps/admin/src/i18n/en.ts':
        "export default { 'demo.hello': 'Hello {name}', 'demo.bye': 'Bye' };\n",
      'apps/admin/src/i18n/es.json': '{ "demo.hello": "Hola {name}" }\n',
      'apps/admin/src/Screen.tsx': "t('demo.hello', { name }); t('demo.bye'); t('demo.nowhere');\n",
      // A test's words are its own.
      'apps/admin/src/Screen.test.tsx': "t('demo.only_in_a_test');\n",
    });
    const { lines, blocking } = await screenReport(root, ['en', 'es']);
    expect(blocking).toBe(2);
    expect(lines).toEqual([
      expect.stringMatching(/^missing\s+es\s+demo\.bye {2}\(apps\/admin\)$/),
      expect.stringMatching(/^missing\s+en\s+demo\.nowhere {2}\(apps\/admin\)$/),
      "2 problem(s) in the screens' strings (apps/admin).\n",
    ]);
  });

  it('fails on a message the runtime cannot render, in English or in Spanish', async () => {
    const root = product({
      'apps/admin/src/i18n/en.ts':
        "export default { 'demo.open': 'Open {name', 'demo.fee': '{n, number, ::currency}', 'demo.ok': 'Fine <here>' };\n",
      'apps/admin/src/i18n/es.json':
        '{ "demo.open": "Abre {name}", "demo.fee": "{n, number, ::currency/USD}", "demo.ok": "Bien {aqui" }\n',
      'apps/admin/src/Screen.tsx': "t('demo.open'); t('demo.fee'); t('demo.ok');\n",
    });
    const { lines, blocking } = await screenReport(root, ['en', 'es']);
    expect(blocking).toBe(3);
    expect(lines.slice(0, 3)).toEqual([
      expect.stringMatching(
        /^invalid\s+en\s+demo\.open {2}\(apps\/admin: .*EXPECT_ARGUMENT_CLOSING_BRACE\)$/,
      ),
      expect.stringMatching(
        /^invalid\s+en\s+demo\.fee {2}\(apps\/admin: .*Currency code is required/,
      ),
      expect.stringMatching(
        /^invalid\s+es\s+demo\.ok {2}\(apps\/admin: .*EXPECT_ARGUMENT_CLOSING_BRACE\)$/,
      ),
    ]);
  });

  it('passes when every language has every string, area files too, and is silent without screens', async () => {
    const root = product({
      'apps/app/src/i18n/en.ts': "export default { 'demo.hello': 'Hello' };\n",
      'apps/app/src/i18n/es.json': '{ "demo.hello": "Hola" }\n',
      'apps/app/src/i18n/home.en.ts': "export default { 'home.title': 'Home' };\n",
      'apps/app/src/i18n/home.es.json': '{ "home.title": "Inicio" }\n',
      'apps/app/src/screens/HelloView.tsx': "t('demo.hello'); t('home.title');\n",
    });
    expect(await screenReport(root, ['en', 'es'])).toEqual({
      lines: ["The screens' 2 strings (apps/app) are complete in es."],
      blocking: 0,
    });
    expect(await screenReport(product({}), ['en', 'es'])).toEqual({ lines: [], blocking: 0 });
  });

  it("finds the playground's admin and app, whose strings are complete in Spanish", async () => {
    const root = findRoot();
    expect(screenSurfaces(root).map((s) => s.shell)).toEqual([
      '@buffcore/admin-shell',
      '@buffcore/app-shell',
    ]);
    const { lines, blocking } = await screenReport(root, ['en', 'es']);
    expect(blocking).toBe(0);
    expect(lines).toEqual([
      expect.stringMatching(/^The screens' \d+ strings \(admin, app\) are complete in es\.$/),
    ]);
  });

  it("reads an installed shell's compiled strings (dist), as a product from the registry has it", async () => {
    const root = product({
      'apps/admin/package.json': '{ "name": "demo-admin" }\n',
      'apps/admin/src/i18n/en.ts': "export default { 'demo.hello': 'Hello' };\n",
      'apps/admin/src/i18n/es.json': '{ "demo.hello": "Hola" }\n',
      'apps/admin/src/Screen.tsx': "t('demo.hello'); t('admin.common.loadMore');\n",
      'apps/admin/node_modules/@buffcore/admin-shell/package.json':
        '{ "name": "@buffcore/admin-shell", "exports": { ".": "./dist/index.js" } }\n',
      'apps/admin/node_modules/@buffcore/admin-shell/dist/index.js': 'export {};\n',
      'apps/admin/node_modules/@buffcore/admin-shell/dist/i18n/common.en.js':
        "export default {\n    'admin.common.loadMore': 'Load more',\n};\n",
      'apps/admin/node_modules/@buffcore/admin-shell/dist/i18n/common.es.json':
        '{ "admin.common.loadMore": "Cargar más" }\n',
    });
    expect(await screenReport(root, ['en', 'es'])).toEqual({
      lines: ["The screens' 1 strings (apps/admin) are complete in es."],
      blocking: 0,
    });
  });

  it("reads the shell's strings: a key the console uses from its shell needs every language too", async () => {
    // The playground's console uses the shell's `admin.common.loadMore`; the shell has no German (de is not among its languages).
    const { lines } = await screenReport(findRoot(), ['en', 'de']);
    expect(lines).toContainEqual(
      expect.stringMatching(/^missing\s+de\s+admin\.common\.loadMore {2}\(admin\)$/),
    );
    expect(lines.some((l) => /\s+en\s+admin\.common\.loadMore/.test(l))).toBe(false);
  });
});
