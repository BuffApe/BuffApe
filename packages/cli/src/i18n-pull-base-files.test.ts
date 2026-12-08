// `ape i18n pull zh-CN` and `pull pt-BR` write the `zh` and `pt` base files: the approved strings
// are asked for under the file code, and land in `zh.json` and `pt.json`, never `zh-CN.json`.
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineProduct } from '@buffcore/config';
import { itemKeys } from '@buffcore/modules/generation';
import { type App, BUFFCORE_VERSION, type Composition } from '@buffcore/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { pullStrings } from './commands/i18n-translate.ts';

const approved: Record<string, string> = { zh: '商店', pt: 'A loja' };
vi.mock('@buffcore/modules/generation', async (original) => ({
  ...(await original<typeof import('@buffcore/modules/generation')>()),
  approvedStrings: vi.fn(async (_ctx: unknown, locale: string) => {
    const key = [...itemKeys(['shop.title']).keys.keys()][0];
    return approved[locale] ? [{ key, text: approved[locale], earlier: [] }] : [];
  }),
}));

let root: string;
const app = { ctx: () => ({}) } as unknown as App;
const composition = {
  product: defineProduct({
    name: 'shop',
    buffcore: BUFFCORE_VERSION,
    platforms: ['web'],
    locales: ['en'],
    features: [],
  }),
  modules: [],
} as unknown as Composition;
const locales = () => join(root, 'src', 'shop', 'locales');

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'ape-pull-'));
  await mkdir(locales(), { recursive: true });
  await writeFile(join(locales(), 'en.ts'), "export default {\n  'shop.title': 'The shop',\n};\n");
});
afterAll(() => rm(root, { recursive: true, force: true }));

it.each([
  ['zh-CN', 'zh', '商店'],
  ['pt-BR', 'pt', 'A loja'],
])('pulls %s into the %s base file', async (asked, code, text) => {
  const pulled = await pullStrings(app, composition, root, asked);
  expect(pulled.written).toEqual(['shop.title']);
  expect(pulled.files).toEqual([join(locales(), `${code}.json`)]);
  expect(JSON.parse(await readFile(join(locales(), `${code}.json`), 'utf8'))).toEqual({
    'shop.title': text,
  });
  expect(existsSync(join(locales(), `${asked}.json`))).toBe(false);
});
