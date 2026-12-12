// `ape i18n check` reads the console and app catalogs of each extension the product grants: the
// playground's feedback and waitlist are complete, and a planted gap fails, naming its package.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { extensionReport } from './commands/i18n-extensions.ts';
import { findRoot, loadComposition } from './project.ts';

/** A product whose API has an installed (compiled) extension, its app's Spanish missing a key. */
function productWithGap(): string {
  const root = mkdtempSync(join(tmpdir(), 'ape-i18n-ext-'));
  const pkg = join(root, 'apps', 'api', 'node_modules', '@acme', 'gaps');
  const files: Record<string, string> = {
    [join(root, 'apps', 'api', 'package.json')]: '{"name":"api"}',
    [join(pkg, 'package.json')]:
      '{"name":"@acme/gaps","type":"module","exports":{".":"./dist/server.js"}}',
    [join(pkg, 'dist', 'server.js')]: 'export default {};',
    [join(pkg, 'dist', 'app', 'i18n', 'en.js')]:
      "export default {\n  'gaps.hello': 'Hello',\n  'gaps.bye': 'Bye',\n};",
    [join(pkg, 'dist', 'app', 'i18n', 'es.json')]: '{"gaps.hello":"Hola"}',
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

describe('ape i18n check: the extensions', () => {
  const root = productWithGap();
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("passes the playground's feedback, waitlist, payments, affiliates, publish and site", async () => {
    const { product } = await loadComposition(findRoot());
    const { lines, blocking } = await extensionReport(
      findRoot(),
      product.extensions,
      product.locales,
    );
    expect(blocking).toBe(0);
    expect(lines.at(-1)).toMatch(
      /^The extensions' \d+ strings \(@buffcore\/feedback, @buffcore\/waitlist, @buffcore\/payments, @buffcore\/affiliates, @buffcore\/publish, @buffcore\/site\) are complete in es\.$/,
    );
  }, 60_000);

  it('fails on a missing Spanish key, naming the package and the key', async () => {
    const grant = { gaps: { package: '@acme/gaps', reads: [] } };
    const { lines, blocking } = await extensionReport(root, grant, ['en', 'es']);
    expect(blocking).toBe(1);
    expect(lines[0]).toMatch(/^missing\s+es\s+gaps\.bye {2}\(@acme\/gaps\)$/);
  });

  it('fails when a granted package is not installed', async () => {
    const grant = { nope: { package: '@acme/nope', reads: [] } };
    const { blocking } = await extensionReport(root, grant, ['en', 'es']);
    expect(blocking).toBe(1);
  });
});
