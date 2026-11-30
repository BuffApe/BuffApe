import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseStructure, readStructure, structureFacts } from './commands/ui/plan-structure.ts';
import {
  refusedStructures,
  starter,
  unsupportedSeparators,
  validStructures,
} from './test/structure-grammar.ts';

const header =
  '# App structure\n| Section | First screen | Who | Place | Main |\n|---|---|---|---|---|\n';
const notes =
  '\nDetail: inside Home; Back to Home.\nPhone: tabs; wider: rail.\nWide lists: list beside detail; preserve selection on resize.';
const home = '| Home | / | members | app | yes |';
const settings = '| Settings | /settings | members | app | yes |';
const folders: string[] = [];
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(() => {
  vi.unstubAllEnvs();
  for (const folder of folders.splice(0)) {
    if (!folder.startsWith(join(tmpdir(), 'buffcore-structure-')))
      throw new Error('Unexpected fixture path');
    rmSync(folder, { recursive: true, force: true });
  }
});
it.each(unsupportedSeparators)(
  'refuses unsupported separator %s anywhere in a line',
  (_name, char) => {
    const lines = [
      `# App${char}structure`,
      `| Sec${char}tion | First screen | Who | Place | Main |`,
      `|---${char}|---|---|---|---|`,
      ...['Home', '/', 'members', 'app', 'yes'].map(
        (_, index, cells) =>
          `| ${cells.map((cell, at) => (at === index ? `${cell}${char}` : cell)).join(' | ')} |`,
      ),
      `Phone:${char} tabs.`,
      `- Detail${char} returns to Home.`,
      `${char}`,
    ];
    for (const locale of ['en', 'es']) {
      vi.stubEnv('LC_ALL', locale);
      for (const [index, line] of lines.entries()) {
        const text =
          index === 0
            ? `${line}\n${header}${home}${notes}`
            : index === 1
              ? `${line}\n|---|---|---|---|---|\n${home}${notes}`
              : index === 2
                ? `${header.split('\n').slice(0, 2).join('\n')}\n${line}\n${home}${notes}`
                : `${header}${home}\n${line}${notes}`;
        const number = index < 2 ? 1 : index === 2 ? 3 : 5;
        expect(() => parseStructure(text)).toThrow(
          new RegExp(
            `${locale === 'es' ? 'Fila' : 'Row'} ${number}.*${locale === 'es' ? 'carácter de control' : 'control character'}`,
          ),
        );
      }
      expect(() => parseStructure(`${header}${home}${notes}\nPhone:${char} tabs.`)).toThrow(
        new RegExp(
          `${locale === 'es' ? 'Fila' : 'Row'} 8.*${locale === 'es' ? 'carácter de control' : 'control character'}`,
        ),
      );
    }
  },
);
it('treats CR-only line endings exactly like LF', () => {
  expect(parseStructure(starter.replace(/\r?\n/g, '\r'))).toEqual(parseStructure(starter));
});
it('uses shape-only screen validation until discovery finds a screen', async () => {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-structure-'));
  folders.push(root);
  mkdirSync(join(root, 'plan'));
  const text = `${header}${settings}${notes}`;
  writeFileSync(join(root, 'plan/structure.md'), text);
  expect(await readStructure(root)).toEqual(parseStructure(text));
  expect(parseStructure(text, [])).toEqual(parseStructure(text));
  expect(() => parseStructure(text.replace('/settings', 'bad key'), [])).toThrow(
    'not a screen key',
  );
  mkdirSync(join(root, 'apps/app/src/app'), { recursive: true });
  writeFileSync(join(root, 'apps/app/src/app/index.tsx'), 'export default function Home() {}');
  await expect(readStructure(root)).rejects.toThrow('was not found');
  expect(() => parseStructure(text, ['/'])).toThrow('was not found');
});
it.each(['en', 'es'])(
  'bounds cell excerpts so long names keep the correction visible (%s)',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const root = mkdtempSync(join(tmpdir(), 'buffcore-structure-'));
    folders.push(root);
    mkdirSync(join(root, 'plan'));
    mkdirSync(join(root, 'apps/app/src/app'), { recursive: true });
    writeFileSync(join(root, 'apps/app/src/app/index.tsx'), 'export default function Home() {}');
    const name = 'A'.repeat(10_000);
    const cases = [
      [
        `${header}| ${name} | | members | app | yes |${notes}`,
        'needs a first screen',
        'necesita una primera pantalla',
      ],
      [
        `${header}| Home | ${name} | members | app | yes |${notes}`,
        'was not found',
        'no se encontró',
      ],
      [
        `${header.replace('Main |', `Main | ${name} |`)}${home}${notes}`,
        'remove the extra column',
        'elimina la columna adicional',
      ],
    ];
    for (const [text, en, es] of cases) {
      writeFileSync(join(root, 'plan/structure.md'), text ?? '');
      const facts = await structureFacts(root);
      expect(facts).toHaveProperty('problem');
      if (!facts || !('problem' in facts)) throw new Error('Expected a refusal');
      expect(facts.problem).toContain(locale === 'es' ? es : en);
      expect(facts.problem).toContain(`${'A'.repeat(60)}…`);
      expect(facts.problem.length).toBeLessThan(500);
    }
    expect(
      parseStructure(`${header}| ${name} | / | members | app | yes |${notes}`).rows[0]?.section,
    ).toBe(name);
  },
);
it('reads one row per section in file order, with several main sections and short notes', () => {
  const plan = parseStructure(`${header}${home}\n${settings}${notes}`, ['/', '/settings']);
  expect(plan.rows).toEqual([
    { section: 'Home', screen: '/', who: 'members', place: 'app', main: true },
    { section: 'Settings', screen: '/settings', who: 'members', place: 'app', main: true },
  ]);
  expect(plan.notes).toHaveLength(3);
});
it.each([
  ['missing first screen', '| Archive | | members | app | no |', 'Archive', 'first screen'],
  ['unknown screen', '| Archive | /archive | members | app | no |', 'Archive', 'not found'],
  ['bad screen key', '| Archive | not a key | members | app | no |', 'Archive', 'screen key'],
  ['repeated name', '| Home | /settings | members | app | no |', 'Home', 'another section'],
  ['invalid main', '| Archive | /settings | members | app | first |', 'Archive', 'yes or no'],
  ['missing audience', '| Archive | /settings | | app | no |', 'Archive', 'Who'],
  [
    'extra column',
    '| Archive | /settings | members | app | no | extra |',
    'Archive',
    'five-column',
  ],
])('refuses %s with its row named', (_reason, row, name, words) => {
  expect(() => parseStructure(`${header}${home}\n${row}${notes}`, ['/', '/settings'])).toThrow(
    new RegExp(`${name}.*${words}`),
  );
});
it('allows the same name in another place or for another audience', () => {
  const rows = [
    settings,
    '| Settings | ConsoleSettings | operators | console | yes |',
    '| Settings | /settings | visitors | app | no |',
  ];
  expect(parseStructure(header + rows.join('\n') + notes).rows).toHaveLength(3);
});
it.each(['', '# App structure', header, '# App structure\nPhone: rail.'])(
  'refuses an absent table or rows (%j)',
  (text) => {
    expect(() => parseStructure(text)).toThrow();
  },
);
it('refuses absent notes and commented-out answers', () => {
  expect(() => parseStructure(header + home)).toThrow('short notes');
  expect(() => parseStructure(`${header}<!-- ${home} -->${notes}`)).toThrow(/Row 4.*<!--/);
});
it('names the offending row in Spanish too', () => {
  vi.stubEnv('LC_ALL', 'es');
  expect(() => parseStructure(`${header}| Archivo | | members | app | no |${notes}`)).toThrow(
    'Archivo necesita una primera pantalla',
  );
});
it('matches existing route and console discovery and parses the starter file', async () => {
  const template = join(import.meta.dirname, '../templates/product');
  expect((await readStructure(template))?.rows.map((row) => row.main)).toEqual([true, true]);
  const root = mkdtempSync(join(tmpdir(), 'buffcore-structure-'));
  folders.push(root);
  expect(await readStructure(root)).toBeNull();
  mkdirSync(join(root, 'plan'));
  mkdirSync(join(root, 'apps/app/src/app'), { recursive: true });
  mkdirSync(join(root, 'apps/admin/src'), { recursive: true });
  writeFileSync(join(root, 'apps/app/src/app/index.tsx'), 'export default function Home() {}');
  writeFileSync(
    join(root, 'apps/admin/src/main.tsx'),
    "const section = { path: '/settings', screen: ConsoleSettings };",
  );
  writeFileSync(
    join(root, 'plan/structure.md'),
    `${header}${home}\n| Settings | ConsoleSettings | operators | console | yes |${notes}`,
  );
  expect((await readStructure(root))?.rows).toHaveLength(2);
  writeFileSync(join(root, 'plan/structure.md'), `${header}${settings}${notes}`);
  expect((await readStructure(root))?.rows[0]?.screen).toBe('/settings');
  writeFileSync(
    join(root, 'plan/structure.md'),
    `${header}| Archive | /absent | members | app | no |${notes}`,
  );
  await expect(readStructure(root)).rejects.toThrow('Archive');
  expect(readFileSync(join(template, 'plan/structure.md'), 'utf8')).toContain('Sign-in:');
});

it('accepts discovered dotted, dynamic and Unicode route keys', () => {
  for (const screen of ['/[...slug]', '/v1.2', '/configuraci\u00f3n']) {
    expect(
      parseStructure(`${header}| Home | ${screen} | members | app | yes |${notes}`, [screen])
        .rows[0]?.screen,
    ).toBe(screen);
  }
  expect(() =>
    parseStructure(`${header}| Home | /../home | members | app | yes |${notes}`),
  ).toThrow('Home');
});

it.each([
  ['orphan row', `${header}${home}\nArchive | | members | app | no |${notes}`, /Row 5.*Archive/],
  [
    'missing leading pipe after notes',
    `${header}${home}${notes}\nArchive | | members | app | no |`,
    /Row 8.*Archive/,
  ],
  [
    'missing trailing pipe',
    `${header}${home}\n| Archive | /settings | members | app | no${notes}`,
    /Row 5.*Archive/,
  ],
  [
    'blank inside the table',
    `${header}${home}\n\n${settings}${notes}`,
    /Row 6.*Settings.*keep the table in one block/,
  ],
  [
    'second table after notes',
    `${header}${home}${notes}\n${header.split('\n').slice(1).join('\n')}${settings}${notes}`,
    /Row 8.*keep the table in one block/,
  ],
  [
    'orphan table after notes',
    `${header}${home}${notes}\n${settings}${notes}`,
    /Row 8.*keep the table in one block/,
  ],
  [
    'pipe before the table',
    `Preview | draft\n${header}${home}${notes}`,
    /Row 1.*Preview.*before the table/,
  ],
])('requires one contiguous table: %s', (_case, text, reason) => {
  expect(() => parseStructure(text, ['/', '/settings'])).toThrow(reason);
});

it('allows one pipe in plain notes but refuses a row-like note with two', () => {
  expect(parseStructure(`${header}${home}\nPhone: Home | Settings.`).notes).toEqual([
    'Phone: Home | Settings.',
  ]);
  expect(() => parseStructure(`${header}${home}\nPhone: Home | Settings | More.`)).toThrow(
    /Row 5.*Phone/,
  );
});

it('reads an escaped pipe as cell text and checks the resulting section name', () => {
  const row = '| Home \\| Saved | / | members | app | yes |';
  expect(parseStructure(`${header}${row}${notes}`).rows[0]?.section).toBe('Home | Saved');
  expect(() => parseStructure(`${header}${row}\n${row}${notes}`)).toThrow(
    'Home | Saved: another section',
  );
});

it('names a separated table line in Spanish', () => {
  vi.stubEnv('LC_ALL', 'es');
  expect(() => parseStructure(`${header}${home}\n\n${settings}${notes}`)).toThrow(
    /Fila 6.*Settings.*mant\u00e9n la tabla en un solo bloque/,
  );
});

const table = `${header}${home}\n${settings}`;
const plainNotes = 'Phone: tabs; wider: rail.';
const columns = ['Section', 'First screen', 'Who', 'Place', 'Main'];
const row = (cells: string[]) => `| ${cells.join(' | ')} |`;

// Walk the ONE decision table at the top of the reader: every state x shape.
const shapes = [
  ['blank', ''],
  ['title', '# Structure'],
  ['row', '| Archive | / | visitors | app | no |'],
  ['note', 'Extra plain words.'],
  ['bullet', '- Extra plain words.'],
  ['other', '---'],
  ['forbidden', 'Text\u0085Note'],
] as const;
const lineCases = (['before', 'in', 'after'] as const).flatMap((state) =>
  shapes.flatMap(([kind, line]) =>
    ['\n', '\r\n', '\r'].map((ending) => ({ state, kind, line, ending })),
  ),
);
it.each(lineCases)('walks $state / $kind with $ending', ({ state, kind, line, ending }) => {
  const beforeRow = `${row(columns)}\n|---|---|---|---|---|\n${home}\n${plainNotes}`;
  const text = (
    state === 'before'
      ? kind === 'row'
        ? beforeRow
        : `${line}\n${table}\n${plainNotes}`
      : state === 'in'
        ? `${table}\n${line}\n${plainNotes}`
        : `${table}\n${plainNotes}\n${line}`
  ).replace(/\n/g, ending);
  const accepted =
    kind === 'blank' ||
    (state === 'before'
      ? kind === 'title' || kind === 'row'
      : state === 'in'
        ? ['row', 'note', 'bullet'].includes(kind)
        : ['note', 'bullet'].includes(kind));
  if (!accepted) {
    expect(() => parseStructure(text)).toThrow(
      new RegExp(
        `Row \\d+.*${kind === 'forbidden' ? 'control character' : kind === 'row' ? 'one block' : state === 'before' ? 'before the table' : 'plain notes'}`,
      ),
    );
    return;
  }
  const result = parseStructure(text);
  expect(result.rows).toHaveLength(
    state === 'before' && kind === 'row' ? 1 : state === 'in' && kind === 'row' ? 3 : 2,
  );
  expect(result.notes).toEqual(
    ['note', 'bullet'].includes(kind)
      ? state === 'in'
        ? [line, plainNotes]
        : [plainNotes, line]
      : [plainNotes],
  );
  if (state === 'in' && ['blank', 'note', 'bullet'].includes(kind))
    expect(() => parseStructure(`${text}\n${settings}`)).toThrow('keep the table in one block');
});

it.each(validStructures)('accepts the allow-list example: %s', (_name, text) => {
  expect(parseStructure(text, ['/', '/settings']).rows).toHaveLength(2);
  expect(parseStructure(text).notes.length).toBeGreaterThan(0);
});
it.each([' ', '\t', '    '])('keeps every table line at column zero (%j)', (indent) => {
  const lines = table.split('\n');
  for (let index = 1; index < lines.length; index++) {
    const indented = lines.map((line, at) => (at === index ? `${indent}${line}` : line));
    expect(() => parseStructure(`${indented.join('\n')}\n${plainNotes}`)).toThrow(
      new RegExp(`Row ${index + 1}`),
    );
  }
});
it.each(refusedStructures)('allow-list regression: refuses $name', ({ text }) => {
  expect(() => parseStructure(text)).toThrow();
});
it.each(['en', 'es'])('names every refused line and its first words (%s)', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  for (const { text, line, excerpt } of refusedStructures) {
    try {
      parseStructure(text);
      expect.fail(`Accepted ${JSON.stringify(text)}`);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(`${locale === 'es' ? 'Fila' : 'Row'} ${line}`);
      expect((error as Error).message).toContain(excerpt);
      expect((error as Error).message).not.toMatch(/TypeError|SyntaxError|undefined/);
    }
  }
});
it.each(['before', 'in', 'after'] as const)('refuses every unsupported shape in %s', (state) => {
  const lines = [
    '    Note here.',
    '\tNote here.',
    '<pre>',
    '</pre>',
    '<!-- comment -->',
    '---',
    '***',
    '___',
    '-',
    '>',
    '<br>',
    '</div>',
    '```',
    '~~~',
    '## Notes',
    'Phone: <br> tabs.',
    'Phone | Home | More.',
    'Ab',
    '12, .',
    '* Go!',
    '+ More words.',
  ];
  for (const line of lines) {
    const text =
      state === 'before'
        ? `${line}\n${table}\n${plainNotes}`
        : state === 'in'
          ? `${table}\n${line}\n${plainNotes}`
          : `${table}\n${plainNotes}\n${line}`;
    expect(() => parseStructure(text), line).toThrow();
  }
});

const probes: { name: string; text: string; reason: RegExp }[] = [];
for (const indent of ['', ' ', '\t', '    ']) {
  for (const fence of ['```', '~~~']) {
    const mark = `${indent}${fence}`;
    for (const [name, text] of [
      ['fenced table with notes', `${mark}md\n${table}\n${mark}\n${plainNotes}`],
      ['fenced table without notes', `${mark}\n${table}\n${mark}`],
      ['fence-only notes', `${table}\n${mark}\n${mark}`],
      ['fence in notes', `${table}\n${plainNotes}\n${mark}`],
    ] as const)
      probes.push({
        name: `${name}: ${JSON.stringify(mark)}`,
        text,
        reason: /Row \d+.*plain notes|Row \d+.*before the table/,
      });
  }
}
for (let index = 0; index < columns.length; index++) {
  for (const [name, cells] of [
    ['renamed header', columns.map((column, at) => (at === index ? column.toLowerCase() : column))],
    ['missing header', columns.filter((_, at) => at !== index)],
    [
      'escaped header',
      index < 4
        ? [
            ...columns.slice(0, index),
            `${columns[index]}\\|${columns[index + 1]}`,
            ...columns.slice(index + 2),
          ]
        : [...columns.slice(0, 4), 'Main\\|Extra'],
    ],
  ] as const) {
    probes.push({
      name: `${name}: ${columns[index]}`,
      text: `${row([...cells])}\n|---|---|---|---|---|\n${home}\n${plainNotes}`,
      reason: new RegExp(`Row 1.*${columns[index]}`),
    });
  }
  for (const token of ['wrong', '---\\|---']) {
    const cells = columns.map((_, at) => (at === index ? token : '---'));
    probes.push({
      name: `separator ${columns[index]}: ${token}`,
      text: `${row(columns)}\n${row(cells)}\n${home}\n${plainNotes}`,
      reason: new RegExp(`Row 2.*${columns[index]}`),
    });
  }
}
for (let index = 0; index <= columns.length; index++) {
  const cells = [...columns.slice(0, index), 'Extra', ...columns.slice(index)];
  probes.push({
    name: `extra header at ${index + 1}`,
    text: `${row(cells)}\n|---|---|---|---|---|\n${home}\n${plainNotes}`,
    reason: /Row 1.*column/,
  });
}
probes.push({
  name: 'extra separator',
  text: `${row(columns)}\n|---|---|---|---|---|---|\n${home}\n${plainNotes}`,
  reason: /Row 2.*6/,
});
it('keeps all 64 adversarial reader probes', () => expect(probes).toHaveLength(64));
it.each(probes)('refuses $name with the line and column or fence named', ({ text, reason }) => {
  expect(() => parseStructure(text)).toThrow(reason);
});

it('returns a plain problem from file reading instead of leaking a parser error', async () => {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-structure-'));
  folders.push(root);
  mkdirSync(join(root, 'plan'));
  for (const { text, line } of refusedStructures) {
    writeFileSync(join(root, 'plan/structure.md'), text);
    expect(await structureFacts(root)).toMatchObject({
      rows: [],
      notes: [],
      problem: expect.stringContaining(`Row ${line}`),
    });
  }
});

it('accepts aligned separators and trimmed headers but only unescapes data cells', () => {
  const text = `${row(columns.map((column) => `  ${column}  `))}\n|:---|---:|:---:|-|--|\n| Home \\| Saved | / | members | app | yes |\n${plainNotes}`;
  expect(parseStructure(text).rows[0]?.section).toBe('Home | Saved');
});

it('names fence and header refusals in Spanish', () => {
  vi.stubEnv('LC_ALL', 'es');
  expect(() => parseStructure(`~~~\n${table}\n${plainNotes}`)).toThrow(/Fila 1.*antes de la tabla/);
  expect(() => parseStructure(`${table.replace('First screen', 'Screen')}\n${plainNotes}`)).toThrow(
    /Fila 2.*First screen/,
  );
});
