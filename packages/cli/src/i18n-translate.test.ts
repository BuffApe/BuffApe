// `ape i18n translate` and `pull` on a product in a temporary folder: the missing Spanish strings
// are drafted, approved (the set published), pulled into the module's Spanish catalog file, and
// `ape i18n check` passes. Pull never overwrites a string a person wrote by hand. Fixtures only.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineProduct } from '@buffcore/config';
import { aiModule } from '@buffcore/modules/ai';
import audit from '@buffcore/modules/audit';
import content, { publishSet } from '@buffcore/modules/content';
import { generationModule } from '@buffcore/modules/generation';
import identity, { closeAuth } from '@buffcore/modules/identity';
import inbox from '@buffcore/modules/inbox';
import { BUFFCORE_VERSION, type Composition, defineModule } from '@buffcore/server';
import { createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { englishFiles, fileOfKey, localeFileFor } from './commands/catalog-files.ts';
import { checkReport } from './commands/i18n.ts';
import {
  pullStrings,
  TRANSLATOR,
  translateStrings,
  waitForRun,
} from './commands/i18n-translate.ts';

const MODEL = 'claude-haiku-5-5';
const EN: Record<string, string> = {
  'shop.title': 'The shop',
  'shop.items': '{count, plural, one {# item} other {# items}}',
  'shop.errors.notFound': "That item isn't here.",
};
const ES = {
  'shop.title': 'La tienda',
  'shop.items': '{count, plural, one {# artículo} other {# artículos}}',
  'shop.errors.notFound': 'Ese artículo no está aquí.',
};
const BY_HAND = 'La tiendita';
const OURS = { en: 'Our shop', es: 'Nuestra tienda' };

const englishSource = `/** The shop's strings. */
export default {
  'shop.title': 'The shop',
  'shop.items': '{count, plural, one {# item} other {# items}}',
  'shop.errors.notFound': "That item isn't here.",
};
`;

const profile = {
  runtime: 'direct' as const,
  candidates: [{ provider: 'anthropic' as const, model: MODEL }] as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 8000 },
};
const items = (keys: string[]) =>
  keys.map((key) => ({
    key: key.replace('notFound', 'not-found'),
    content: { text: ES[key as keyof typeof ES] },
  }));
const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: { 'i18n.translate': profile, 'content.qa': profile },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'i18n.translate': [
      {
        when: { items: [{ key: 'shop.title', content: { text: OURS.en } }] },
        output: { items: [{ key: 'shop.title', content: { text: OURS.es } }] },
      },
      { when: { kind: 'catalog' }, output: { items: items(Object.keys(ES)) } },
    ],
    'content.qa': [{ output: { passed: true, reasons: [] } }],
  },
});
const generation = generationModule({
  kinds: {},
  qa: { class: 'authoring', instructions: { v1: 'Check each string reads naturally.' } },
});

describe('ape i18n translate and pull', () => {
  let root: string;
  let t: TestApp;
  let composition: Composition;
  const spanishFile = () => join(root, 'src', 'shop', 'locales', 'es.json');
  const spanish = async () => JSON.parse(await readFile(spanishFile(), 'utf8'));
  const shop = (es: Record<string, string>) =>
    defineModule({ key: 'shop', description: 'The shop.', catalog: { en: EN, es } });
  /** The composition as the product reads it: its Spanish catalog as the file says now. */
  const compose = async () => ({
    ...composition,
    modules: [...composition.modules.filter((m) => m.key !== 'shop'), shop(await spanish())],
  });
  /** Draft, wait, approve: what a development review does with `ape review approve`. */
  const draftAndApprove = async () => {
    const done = await translateStrings(t.app, await compose(), 'es');
    await drainJobs(t.app);
    const run = await waitForRun(t.app.ctx({ actor: TRANSLATOR }), done.run?.id ?? '', {
      every: 10,
    });
    expect(run).toMatchObject({ status: 'done', flaggedCount: 0, setState: 'in_review' });
    await publishSet(t.app.ctx({ actor: { kind: 'operator', id: 'owner' } }), run.setId);
    return run;
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ape-i18n-'));
    await mkdir(join(root, 'src', 'shop', 'locales'), { recursive: true });
    await writeFile(join(root, 'src', 'shop', 'locales', 'en.ts'), englishSource);
    await writeFile(spanishFile(), '{}\n');
    const product = defineProduct({
      name: 'shop',
      buffcore: BUFFCORE_VERSION,
      platforms: ['web'],
      locales: ['en', 'es'],
      features: ['ai', 'generation'],
    });
    composition = {
      product,
      modules: [identity, audit, inbox, content, ai, generation, shop({})],
    };
    t = await createTestApp({ modules: composition.modules, product });
  }, 60_000);
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
    await rm(root, { recursive: true, force: true });
  });

  it('finds the catalog file that goes with each English string', async () => {
    const owners = fileOfKey(await englishFiles([root]));
    const english = owners.get('shop.errors.notFound') ?? '';
    expect(english).toBe(join(root, 'src', 'shop', 'locales', 'en.ts'));
    expect(localeFileFor(english, 'es')).toBe(spanishFile());
    expect(localeFileFor(join(root, 'core.en.ts'), 'vi')).toBe(join(root, 'vi.json'));
  });

  it('refuses English and a language neither the product nor the console speaks', async () => {
    await expect(translateStrings(t.app, composition, 'en')).rejects.toThrow(/besides English/);
    await expect(pullStrings(t.app, composition, root, 'de')).rejects.toThrow(
      /: es, zh-CN, ja, ko, fr, pt-BR, tr, ru$/,
    );
  });

  it('accepts zh-CN, pt-BR and fr to pull, with nothing approved yet', async () => {
    for (const code of ['zh-CN', 'pt-BR', 'fr'])
      expect((await pullStrings(t.app, composition, root, code)).written).toEqual([]);
  });

  it('drafts the missing Spanish strings; approved, pull writes them and the check passes', async () => {
    expect(checkReport(await compose()).blocking).toBe(3);
    // Nothing reaches the file while the set waits for review.
    const done = await translateStrings(t.app, await compose(), 'es');
    expect(done.run?.setTitle).toBe('Strings in Spanish');
    await drainJobs(t.app);
    expect(await pullStrings(t.app, composition, root, 'es')).toMatchObject({ written: [] });
    expect(await spanish()).toEqual({});

    const run = await waitForRun(t.app.ctx({ actor: TRANSLATOR }), done.run?.id ?? '');
    await publishSet(t.app.ctx({ actor: { kind: 'operator', id: 'owner' } }), run.setId);
    const pulled = await pullStrings(t.app, composition, root, 'es');
    expect(pulled).toMatchObject({ kept: [], unplaced: [], files: [spanishFile()] });
    expect(pulled.written.sort()).toEqual(Object.keys(ES).sort());
    expect(await spanish()).toEqual(ES);
    expect(await readFile(spanishFile(), 'utf8')).toMatch(/^\{\n {2}"/);
    expect(checkReport(await compose()).blocking).toBe(0);
    expect((await translateStrings(t.app, await compose(), 'es')).run).toBeNull();
  }, 60_000);

  it('never overwrites a string a person wrote by hand; replaces one it pulled before', async () => {
    // A person edits the title by hand; then its English changes, and it is drafted and approved.
    await writeFile(spanishFile(), JSON.stringify({ ...ES, 'shop.title': BY_HAND }, null, 2));
    EN['shop.title'] = OURS.en;
    const run = await draftAndApprove();
    expect(run.itemCount).toBe(1);
    expect(await pullStrings(t.app, composition, root, 'es')).toMatchObject({
      written: [],
      kept: ['shop.title'],
    });
    expect((await spanish())['shop.title']).toBe(BY_HAND);

    // The text pulled before, untouched, is replaced by the newer approval.
    await writeFile(spanishFile(), JSON.stringify(ES, null, 2));
    expect(await pullStrings(t.app, composition, root, 'es')).toMatchObject({
      written: ['shop.title'],
      kept: [],
    });
    expect(await spanish()).toEqual({ ...ES, 'shop.title': OURS.es });
  }, 60_000);
});
