import { globSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { expect, it } from 'vitest';

// Keep file-reading tests outside the app folder that Metro's milestone scan follows.
const root = resolve(import.meta.dirname, '..');
const catalogs = globSync(['**/{i18n,locales}/**/*.{ts,json}', '**/{en,*.en,messages.*}.ts'], {
  cwd: root,
  exclude: ['**/node_modules', '**/dist', '**/coverage', '**/.*'],
})
  .map((path) => path.split(sep).join('/'))
  .sort();

const digit = String.raw`\p{Nd}`;
const digits = String.raw`(?:${digit}{1,3}(?:[,\u00a0\u202f]${digit}{3})+(?:\.${digit}+)?|${digit}{1,3}(?:\.${digit}{3})+(?:,${digit}+)?|${digit}+(?:[.,]${digit}+)?)`;
const continuation = String.raw`[\p{L}\p{N}/-]`;
// A separator between digits continues the token too, even if the number pattern backtracks.
const separator = String.raw`[.,\u00a0\u202f]`;
const tokenStart = `(?<!${continuation}|${digit}${separator})`;
const tokenEnd = `(?!${continuation}|${separator}${digit})`;
const number = `${tokenStart}${digits}${tokenEnd}`;
const currency = String.raw`(?:\p{Sc}|${Intl.supportedValuesOf('currency').join('|')})`;
const sign = String.raw`(?:[+\u2212-]\s*)?`;
const amount = new RegExp(
  String.raw`${tokenStart}(?:${sign}${currency}\s*${sign}${digits}|${sign}${digits}\s*${sign}${currency})${tokenEnd}`,
  'u',
);
const noun = String.raw`\b(?:people|person|members?|messages?|personas?|miembros?|mensajes?)\b`;
const count = new RegExp(
  String.raw`${number}\s+${noun}|${noun}(?:\s+(?:sent|enviados))?\s*[:(]?\s*${number}`,
  'iu',
);

it.each([
  'Person 12AB',
  'Members 2026-11-19',
  'People: {count}',
  'ID-12 people',
  '12/34 members',
  '2026-11-19 members',
  'v1.2.3 members',
  'Members 1.2.3',
])('allows placeholders and non-count identifiers in %j', (copy) => {
  expect(copy.match(amount) ?? copy.match(count)).toBeNull();
});

it.each([
  ['Members 12', 'Members 12'],
  ['12 members', '12 members'],
  ['USD -1,234.56', 'USD -1,234.56'],
  ['-$5', '-$5'],
  ['5 EUR', '5 EUR'],
  ['12 miembros', '12 miembros'],
  ['1,234 members', '1,234 members'],
  ["title: 'Balance $12.50'", '$12.50'],
])('rejects the literal number in %j', (copy, expected) => {
  expect((copy.match(amount) ?? copy.match(count))?.[0]).toBe(expected);
});

it.each(['prototype/scenes.ts', ...catalogs])(
  '%s takes amounts and counts from the store',
  (path) => {
    const copy = readFileSync(join(root, path), 'utf8');
    const typed = copy.match(amount) ?? copy.match(count);
    expect(
      typed?.[0],
      'Format the model value with Intl and pass it to t() as a placeholder',
    ).toBeUndefined();
  },
);
