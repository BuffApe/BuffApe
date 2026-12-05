import { join } from 'node:path';
import type { FirstSurface } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { readChanges } from '../change-file.ts';
import { adminScreens, appScreens } from '../inventory-screens.ts';
import { SURFACE_FIELD, SURFACE_LINE } from '../prototype/comp.ts';
import { en } from './plan-structure.en.ts';
import { es } from './plan-structure.es.ts';
import { readInside } from './real-file.ts';

export interface StructureRow {
  section: string;
  screen: string;
  who: string;
  place: string;
  main: boolean;
  /** The change that adds this first screen, while its route does not exist yet. */
  planned?: string;
}
/** The screens each change file lists under `touches.screens`, by change id. */
export type ChangeScreens = ReadonlyMap<string, readonly string[]>;
/** `/billing (planned, C-020)`: a first screen a change adds, before its route exists. */
const PLANNED = /^(.*\S) \(planned, (C-\d{3,})\)$/u;
const messages = createI18n({ catalogs: [{ en, es }] });

/**
 * ALLOW-LIST: state x raw line shape -> action (all other shapes -> refuse that line).
 * Shape          | before table       | in table                | after table / notes
 * forbidden char | refuse             | refuse                  | refuse
 * empty line     | stay               | end table               | stay
 * # Title        | stay               | refuse                  | refuse
 * Surface: x     | stay (once)        | refuse                  | refuse
 * | cells |      | start table        | append row              | refuse (one block)
 * plain note     | refuse             | end table, add note     | add note
 * anything else  | refuse             | refuse                  | refuse
 * Titles, rows and notes start at column 0; a row ends with an unescaped |.
 * A title is # then a space and letter/digit, with no <, > or |.
 * The one header field is `Surface: desktop` or `Surface: phone` (which surface comes first; any
 * case, spaces around the value trimmed); absent, desktop. Another value, or a second one, is refused.
 * A note starts with a letter/digit or - / * then a space and letter/digit;
 * it has >=3 Unicode letters/digits, no HTML tag shape, and <=1 pipe.
 * No trimming or comment stripping: unsupported lines never disappear or count as notes.
 * Split CRLF, CR and LF before classifying; refuse NEL, U+2028/2029, FF, VT and NUL anywhere.
 * Table cells are checked below: header, separator, >=1 data row; >=1 note is required.
 */
type Translate = (key: keyof typeof en, values?: Record<string, string>) => string;
type SourceLine = { text: string; number: string };
const columns = ['Section', 'First screen', 'Who', 'Place', 'Main'];

function excerpt(value: string, limit = 60) {
  const text = value.replace(
    /[\u0085\u2028\u2029\f\v\0]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function isNote(line: string) {
  return (
    /^(?:[-*] )?[\p{L}\p{N}]/u.test(line) &&
    (line.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3 &&
    !/<\/?[A-Za-z!]/.test(line) &&
    line.split('|').length <= 2
  );
}

function sourceName(line: SourceLine, t: Translate) {
  return t('structure.source', {
    row: t('structure.row', { number: line.number }),
    text: excerpt(line.text.trim(), 80),
  });
}

function structureLines(text: string, t: Translate, numbers: Intl.NumberFormat) {
  const table: SourceLine[] = [];
  const notes: string[] = [];
  let surface: FirstSurface | undefined;
  let state: 'before' | 'in' | 'after' = 'before';
  for (const [index, line] of text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .entries()) {
    const source = { text: line, number: numbers.format(index + 1) };
    const row = sourceName(source, t);
    if (/[\u0085\u2028\u2029\f\v\0]/.test(line)) throw new Error(t('structure.control', { row }));
    if (line === '') {
      if (state === 'in') state = 'after';
    } else if (state === 'before' && /^# [\p{L}\p{N}][^<>|]*$/u.test(line)) {
      // Only titles, the surface and empty lines may precede the table.
    } else if (state === 'before' && SURFACE_FIELD.test(line)) {
      const found = SURFACE_LINE.exec(line);
      if (surface || !found) throw new Error(t('structure.surface', { row }));
      surface = found[1]?.toLowerCase() as FirstSurface;
    } else if (/^\|.*(?<!\\)\|$/.test(line)) {
      if (state === 'after') throw new Error(t('structure.contiguous', { row }));
      table.push(source);
      state = 'in';
    } else if (state !== 'before' && isNote(line)) {
      notes.push(line);
      state = 'after';
    } else {
      throw new Error(t(state === 'before' ? 'structure.before' : 'structure.noteShape', { row }));
    }
  }
  return { table, notes, surface: surface ?? 'desktop' };
}

const cells = (line: string) =>
  line
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((cell) => cell.trim());

function checkColumns(table: SourceLine[], t: Translate, numbers: Intl.NumberFormat) {
  if (table.length < 2) throw new Error(t('structure.table'));
  for (const [index, source] of table.slice(0, 2).entries()) {
    const values = cells(source.text);
    const at =
      index === 0
        ? columns.findIndex((column, position) => values[position] !== column)
        : columns.findIndex((_, position) => !/^:?-+:?$/.test(values[position] ?? ''));
    const row = sourceName(source, t);
    if (at !== -1)
      throw new Error(
        t(index === 0 ? 'structure.headerColumn' : 'structure.separator', {
          row,
          column: columns[at] ?? '',
          number: numbers.format(at + 1),
        }),
      );
    if (values.length > 5)
      throw new Error(
        t(index === 0 ? 'structure.extraColumn' : 'structure.separator', {
          row,
          column: index === 0 ? excerpt(values[5] ?? '') : numbers.format(6),
        }),
      );
  }
}

function structureRows(
  table: SourceLine[],
  t: Translate,
  screens?: readonly string[],
  changes?: ChangeScreens,
) {
  const rows: StructureRow[] = [];
  const seen = new Set<string>();
  for (const line of table.slice(2)) {
    // Escapes are text only in DATA cells, never in header/separator comparisons.
    const values = cells(line.text).map((cell) => cell.replace(/\\\|/g, '|'));
    const [section = '', cell = '', who = '', place = '', main = ''] = values;
    const plan = PLANNED.exec(cell);
    const screen = plan?.[1] ?? cell;
    const change = plan?.[2] ?? '';
    const row = `${sourceName(line, t)}${section ? `: ${excerpt(section)}` : ''}`;
    const fail = (key: keyof typeof en) => {
      throw new Error(t(key, { row, screen: excerpt(screen), change }));
    };
    if (values.length !== 5 || !section || !who || !place) fail('structure.fields');
    if (!screen) fail('structure.first');
    if (
      !/^(?:\/|\/?[\p{L}\p{N}_[\]().-]+(?:\/[\p{L}\p{N}_[\]().-]+)*)$/u.test(screen) ||
      screen.split('/').some((part) => part === '.' || part === '..')
    )
      fail('structure.key');
    // A planned row turns ordinary once its route exists; until then its change must list it.
    const exists = !!screens?.length && screens.includes(screen);
    const planned = plan && !exists ? change : undefined;
    if (planned && changes && !changes.get(planned)?.includes(screen)) fail('structure.planned');
    if (!planned && screens?.length && !exists) fail('structure.unknown');
    const identity = JSON.stringify([
      section.toLowerCase(),
      place.toLowerCase(),
      who.toLowerCase(),
    ]);
    if (seen.has(identity)) fail('structure.repeated');
    if (!/^(yes|no)$/.test(main)) fail('structure.main');
    seen.add(identity);
    rows.push({
      section,
      screen,
      who,
      place,
      main: main === 'yes',
      ...(planned ? { planned } : {}),
    });
  }
  if (!rows.length) throw new Error(t('structure.empty'));
  return rows;
}

/**
 * Planning/build time only. Screen keys are inventory routes or console screen names, or a
 * planned one (`/billing (planned, C-020)`) that the named change lists under its screens.
 */
export function parseStructure(text: string, screens?: readonly string[], changes?: ChangeScreens) {
  const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
  const t: Translate = (key, values) => messages.t(locale, key, values);
  const numbers = new Intl.NumberFormat(locale);
  const { table, notes, surface } = structureLines(text, t, numbers);
  checkColumns(table, t, numbers);
  const rows = structureRows(table, t, screens, changes);
  if (!notes.length) throw new Error(t('structure.notes'));
  return { rows, notes, surface };
}

/** Reuse the inventory's discovery; no product code is loaded and no navigation is inferred. */
export async function readStructure(root: string) {
  // Missing, or a link, hard link or junction leading out of the product: no structure to show.
  const read = await readInside(join(root, 'plan/structure.md'), [root]);
  if (!read) return null;
  const text = read.bytes.toString('utf8');
  const [app, admin, planned] = await Promise.all([
    appScreens(root, root),
    adminScreens(root, root),
    readChanges(root),
  ]);
  const screens = [
    ...app.map((item) => item.route),
    ...admin.flatMap((item) => [item.path, item.screen]),
  ];
  const changes = new Map(planned.changes.map((c) => [c.id, c.touches.screens]));
  return parseStructure(text, screens, changes);
}

/** A malformed structure must not hide the rest of an older product's plan. */
export async function structureFacts(root: string) {
  try {
    return await readStructure(root);
  } catch (error) {
    return {
      rows: [],
      notes: [],
      problem: String(error instanceof Error ? error.message : error).slice(0, 4000),
    };
  }
}
