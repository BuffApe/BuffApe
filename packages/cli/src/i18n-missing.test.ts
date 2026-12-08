import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, onTestFinished } from 'vitest';
import { readLanguage } from './commands/catalog-files.ts';
import { glossaryFile, missingReport, missingStrings } from './commands/i18n-missing.ts';
import { addFileStrings } from './commands/i18n-translate.ts';

const repo = mkdtempSync(join(tmpdir(), 'ape-missing-'));
const dir = join(repo, 'packages', 'demo', 'src', 'i18n');
mkdirSync(dir, { recursive: true });
mkdirSync(join(repo, 'packages', 'i18n', 'glossary'), { recursive: true });
const put = (name: string, value: unknown) =>
  writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
put(
  'people.en.ts',
  `export default {\n  'people.title': 'People in BuffCore',\n  'people.count': '{count} people',\n};\n`,
);
put('people.zh.json', { 'people.title': 'BuffCore 中的人员', 'people.count': '{count} 人' });
put('people.fr.json', { 'people.title': 'Les personnes', 'people.count': '{nombre} personnes' });
put('people.fr-CA.json', { 'people.count': '{count} personnes' });
put('people.ja.json', { 'people.title': '人々' });
writeFileSync(glossaryFile(repo, 'ja'), JSON.stringify({ keep: ['BuffCore'] }));
const english = join(dir, 'people.en.ts');

afterAll(() => rmSync(repo, { recursive: true, force: true }));

describe('reading a language beside an English file', () => {
  it('reads zh-CN as the zh base file and pt-BR as pt', async () => {
    expect(await readLanguage(english, 'zh-CN')).toEqual(await readLanguage(english, 'zh'));
    expect((await readLanguage(english, 'zh-CN'))['people.count']).toBe('{count} 人');
    expect(await readLanguage(english, 'pt-BR')).toEqual({});
  });

  it('reads a regional file as differences over its base file', async () => {
    expect(await readLanguage(english, 'fr-CA')).toEqual({
      'people.title': 'Les personnes',
      'people.count': '{count} personnes',
    });
  });
});

describe('ape i18n missing', () => {
  it('counts what each language lacks, and fails only on broken strings', async () => {
    const gaps = await missingStrings(
      [join(repo, 'packages')],
      ['en', 'zh-CN', 'ja', 'ko', 'pt-BR', 'fr-CA', 'fr'],
      repo,
    );
    const by = Object.fromEntries(gaps.map((row) => [row.locale, row]));
    expect(Object.keys(by)).toEqual(['zh-CN', 'ja', 'ko', 'pt-BR', 'fr-CA', 'fr']);
    expect(by['zh-CN']).toMatchObject({ total: 2, missing: [], broken: [] });
    expect(by.ko).toMatchObject({ missing: ['people.title', 'people.count'], broken: [] });
    expect(by['fr-CA']?.broken).toEqual([]);
    expect(by.fr?.broken).toEqual(['people.count (placeholders)']);
    expect(by.ja?.missing).toEqual(['people.count']);
    expect(by.ja?.broken).toEqual(['people.title (glossary: BuffCore)']);

    const quiet = missingReport(gaps.filter((row) => ['ko', 'pt-BR'].includes(row.locale)));
    expect(quiet.broken).toBe(0);
    expect(quiet.lines).toEqual([
      'ko     2 of 2 missing (read in English)',
      'pt-BR  2 of 2 missing (read in English)',
    ]);
    const listed = missingReport(
      gaps.filter((row) => row.locale === 'fr'),
      true,
    );
    expect(listed.broken).toBe(1);
    expect(listed.lines).toEqual([
      'fr     0 of 2 missing (read in English), 1 broken',
      '  broken   people.count (placeholders)',
    ]);
    expect(
      missingReport(
        gaps.filter((row) => row.locale === 'ko'),
        true,
      ).lines,
    ).toContain('  missing  people.title');
  });
});

describe('the approval words', () => {
  it("are translated beside the studio's strings, which load them", async () => {
    const own = mkdtempSync(join(tmpdir(), 'ape-approval-'));
    onTestFinished(() => rmSync(own, { recursive: true, force: true }));
    const contracts = join(own, 'packages', 'contracts', 'src', 'modules');
    const studio = join(own, 'packages', 'admin-shell', 'src', 'workbench', 'studio', 'i18n');
    mkdirSync(contracts, { recursive: true });
    mkdirSync(studio, { recursive: true });
    writeFileSync(
      join(contracts, 'workbench-approval.en.ts'),
      `export default {
  'places.pair': '{extension} sends personal data to {host}.',
};
`,
    );
    const count = async () =>
      (await missingStrings([join(own, 'packages')], ['fr'], own))[0]?.missing.length;
    const before = await count();
    writeFileSync(
      join(studio, 'approval.fr.json'),
      JSON.stringify({ 'places.pair': '{extension} envoie des données personnelles à {host}.' }),
    );
    expect(before).toBe(1);
    expect(await count()).toBe(0);
  });
});

describe("ape i18n translate, for the screens' strings", () => {
  it('drafts the keys an English file defines that the language lacks', async () => {
    const product = join(repo, 'apps', 'shop');
    mkdirSync(product, { recursive: true });
    const english: Record<string, string> = { 'people.title': 'Kept from the server' };
    const missing: string[] = [];
    await addFileStrings(product, 'ja', english, missing);
    expect(english).toEqual({
      'people.title': 'Kept from the server',
      'people.count': '{count} people',
    });
    expect(missing).toEqual(['people.count']);
    const none: string[] = [];
    await addFileStrings(product, 'zh-CN', {}, none);
    expect(none).toEqual([]);
  });
});
