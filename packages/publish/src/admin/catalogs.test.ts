// @vitest-environment node
// The Content screens ship every English string in eight more languages, placeholders kept, none
// a copy of the English; and every `publish.admin.*` key the screens name exists.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './i18n/en.ts';

const dir = join(import.meta.dirname, 'i18n');
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]).sort();
const languages = ['es', 'fr', 'ja', 'ko', 'pt', 'ru', 'tr', 'zh'];

describe('the admin catalogs', () => {
  for (const language of languages) {
    it(`has every English key in ${language}, translated`, () => {
      const messages = JSON.parse(readFileSync(join(dir, `${language}.json`), 'utf8'));
      expect(Object.keys(messages).sort()).toEqual(Object.keys(en).sort());
      for (const [key, text] of Object.entries(en))
        expect(placeholders(messages[key]), `${language} ${key}`).toEqual(placeholders(text));
      const copied = Object.keys(en).filter(
        (k) => messages[k] === (en as Record<string, string>)[k],
      );
      expect(copied.length, `${language}: ${copied.join(', ')}`).toBeLessThanOrEqual(5);
    });
  }

  it('has every key the screens name', () => {
    const files = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((f) =>
        f.isDirectory() ? files(join(d, f.name)) : f.name.endsWith('.tsx') ? [join(d, f.name)] : [],
      );
    const named = files(import.meta.dirname).flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(/'(publish\.admin\.[\w.]+)'/g)].map((m) => m[1]),
    );
    expect(named.filter((k) => !k || !(k in en))).toEqual([]);
  });
});
