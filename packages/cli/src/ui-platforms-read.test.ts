import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readPlatforms } from './commands/ui/platforms-read.ts';

const folders: string[] = [];
afterEach(() => {
  for (const root of folders.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A product folder with a config body and, when given, the app's app.json. */
function product(config: string | null, app?: unknown, where = 'apps/app') {
  const root = mkdtempSync(join(tmpdir(), 'ape-platforms-'));
  folders.push(root);
  if (config !== null) writeFileSync(join(root, 'buffcore.config.ts'), config);
  if (app !== undefined) {
    mkdirSync(join(root, where), { recursive: true });
    writeFileSync(join(root, where, 'package.json'), '{}');
    writeFileSync(
      join(root, where, 'app.json'),
      typeof app === 'string' ? app : JSON.stringify(app),
    );
  }
  return root;
}
const list = (...names: string[]) =>
  `import { defineProduct } from '@buffcore/config';\nexport default defineProduct({\n  name: 'x',\n  platforms: [${names.map((n) => `'${n}'`).join(', ')}],\n  locales: ['en'],\n});\n`;
const off = { on: false };

describe('readPlatforms', () => {
  it('reads web only, one phone platform, or all three', () => {
    expect(readPlatforms(product(list('web')))).toEqual({ ios: off, android: off });
    expect(readPlatforms(product(list('web', 'ios')))).toEqual({ ios: { on: true }, android: off });
    expect(readPlatforms(product(list('web', 'ios', 'android')))).toEqual({
      ios: { on: true },
      android: { on: true },
    });
    expect(readPlatforms(product(list('android')))).toEqual({ ios: off, android: { on: true } });
  });

  it('reads the store IDs, with placeholder only for com.example', () => {
    const app = {
      expo: {
        ios: { bundleIdentifier: 'com.example.shop' },
        android: { package: 'com.acme.shop' },
      },
    };
    expect(readPlatforms(product(list('web', 'ios', 'android'), app))).toEqual({
      ios: { on: true, id: 'com.example.shop', placeholder: true },
      android: { on: true, id: 'com.acme.shop' },
    });
    // An ID is read for a platform that is off too; the app folder may sit at the root.
    expect(readPlatforms(product(list('web'), app, 'app'))).toEqual({
      ios: { on: false, id: 'com.example.shop', placeholder: true },
      android: { on: false, id: 'com.acme.shop' },
    });
  });

  it('reads CRLF, comments, double quotes, trailing commas and odd spacing', () => {
    const config = `export default {\r\n  // platforms: ['web']\r\n  "platforms" :\r\n   [ "web" ,\r\n 'ios' , ],\r\n};\r\n`;
    expect(readPlatforms(product(config))).toEqual({ ios: { on: true }, android: off });
  });

  it('is unknown when platforms is computed, repeated or not a plain list', () => {
    for (const config of [
      "const platforms = ['web', 'ios'];\nexport default { platforms };",
      'export default { platforms: list };',
      "export default { platforms: [...base, 'ios'] };",
      "export default { platforms: ['web', name] };",
      "export default { platforms: ['web'].concat(more) };",
      'export default { platforms: [`web`, `ios`] };',
      "export default { ...base, platforms: ['web', 'ios'] };",
      "export default { platforms: ['web'], ...base };",
      "export default { platforms: ['web'], other: { platforms: ['ios'] } };",
      "export default { name: 'x' };",
      '',
    ])
      expect(readPlatforms(product(config)), config).toBeUndefined();
  });

  it('is unknown when the config is missing or too big', () => {
    expect(readPlatforms(product(null))).toBeUndefined();
    expect(readPlatforms(product(`${list('web', 'ios')}// ${'x'.repeat(70_000)}`))).toBeUndefined();
  });

  it('is unknown when the config is a symlink', (context) => {
    const root = product(null);
    const outside = product(list('web', 'ios'));
    try {
      symlinkSync(join(outside, 'buffcore.config.ts'), join(root, 'buffcore.config.ts'), 'file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return context.skip();
      throw error;
    }
    expect(readPlatforms(root)).toBeUndefined();
  });

  it('keeps the platforms but shows no IDs when app.json is missing, invalid or odd', () => {
    const on = { ios: { on: true }, android: { on: true } };
    const config = list('web', 'ios', 'android');
    const withApp = (app: unknown) => readPlatforms(product(config, app));
    expect(readPlatforms(product(config))).toEqual(on);
    expect(withApp('{ not json')).toEqual(on);
    expect(withApp('null')).toEqual(on);
    expect(withApp({ expo: { ios: { bundleIdentifier: 5 }, android: {} } })).toEqual(on);
    expect(withApp({ expo: { ios: { bundleIdentifier: 'x'.repeat(201) } } })).toEqual(on);
    expect(withApp({ expo: { ios: { bundleIdentifier: '' } } })).toEqual(on);
    expect(withApp(`{"expo":{"ios":{"bundleIdentifier":"${'x'.repeat(70_000)}"}}}`)).toEqual(on);
  });

  it('ignores an app folder that is a link (a junction works without a privilege)', () => {
    const on = { ios: { on: true }, android: { on: true } };
    const root = product(list('web', 'ios', 'android'));
    const outside = product(null, { expo: { ios: { bundleIdentifier: 'com.acme.linked' } } });
    mkdirSync(join(root, 'apps'));
    symlinkSync(join(outside, 'apps/app'), join(root, 'apps/app'), 'junction');
    expect(readPlatforms(root)).toEqual(on);
  });

  it('ignores an app.json that is a symlink', (context) => {
    const on = { ios: { on: true }, android: { on: true } };
    const root = product(list('web', 'ios', 'android'));
    const outside = product(null, { expo: { ios: { bundleIdentifier: 'com.acme.linked' } } });
    mkdirSync(join(root, 'apps/app'), { recursive: true });
    writeFileSync(join(root, 'apps/app/package.json'), '{}');
    try {
      symlinkSync(join(outside, 'apps/app/app.json'), join(root, 'apps/app/app.json'), 'file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return context.skip();
      throw error;
    }
    expect(readPlatforms(root)).toEqual(on);
  });
});
