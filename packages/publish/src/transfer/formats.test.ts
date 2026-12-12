// The two formats without a database: blocks as Markdown and back, the front matter subset, and
// every reader bounded at the size cap (no pattern backtracks).
import { MAX_IMPORT_CHARS, type SavedBlock } from '@buffcore/contracts/content';
import { describe, expect, it } from 'vitest';
import { type ExportedRecord, readFiles, writeFiles } from './formats.ts';
import { readFrontMatter, writeFrontMatter } from './front-matter.ts';
import { readBody, writeBody } from './markdown.ts';

const p = (text: string): SavedBlock => ({ type: 'paragraph', version: 1, settings: { text } });
const UPLOAD = '01900000-0000-7000-8000-0000000000f1';

/** The refusal's code and line, from a function that throws one. */
const refusedAt = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    const e = error as { code: string; details?: { line?: number } };
    return [e.code, e.details?.line];
  }
  return null;
};

describe('a body as Markdown', () => {
  it('writes the core blocks in their Markdown form and reads them back the same', () => {
    const body: SavedBlock[] = [
      { type: 'heading', version: 1, id: 'install', settings: { level: 2, text: 'Install' } },
      { type: 'heading', version: 1, settings: { level: 4, text: 'Then {#Not an id}' } },
      p('Run **this**.\nThen [that](https://example.test).'),
      { type: 'image', version: 1, settings: { uploadId: UPLOAD, alt: 'A screen' } },
    ];
    const text = writeBody(body);
    expect(text).toBe(
      `## Install {#install}\n\n#### Then {#Not an id}\n\nRun **this**.\nThen [that](https://example.test).\n\n![A screen](upload:${UPLOAD})`,
    );
    expect(readBody(text)).toEqual(body);
  });

  it('fences any block whose Markdown would read back differently, so every body round-trips', () => {
    const body: SavedBlock[] = [
      p('Two\n\nparagraphs'),
      p('# Looks like a title'),
      p('```block'),
      p(''),
      p(' padded'),
      { type: 'paragraph', version: 2, settings: { text: 'a newer paragraph' } },
      { type: 'heading', version: 1, settings: { level: 5, text: 'Too deep' } },
      { type: 'heading', version: 1, settings: { level: 2, text: 'Two\nlines' } },
      { type: 'heading', version: 1, settings: { level: 2 } },
      { type: 'image', version: 1, id: 'shot', settings: { uploadId: UPLOAD, alt: 'x' } },
      { type: 'note', version: 1, settings: { tone: 'info', text: 'A ``` fence\n```' } },
    ];
    const text = writeBody(body);
    expect(text.split('```block').length - 1).toBe(body.length - 1);
    expect(readBody(text)).toEqual(body);
  });

  it('starts a block at a heading, an image or a fence, and keeps a paragraph’s lines together', () => {
    const text = `A line\nanother\n## Head\nText\n![x](upload:${UPLOAD})\n![x](https://example.test/a.png)\n\`\`\`block\n{"type":"note"}\n\`\`\``;
    expect(readBody(text)).toEqual([
      p('A line\nanother'),
      { type: 'heading', version: 1, settings: { level: 2, text: 'Head' } },
      p('Text'),
      { type: 'image', version: 1, settings: { uploadId: UPLOAD, alt: 'x' } },
      p('![x](https://example.test/a.png)'),
      { type: 'note' },
    ]);
    expect(readBody('#Tight\n##### Five')).toEqual([p('#Tight\n##### Five')]);
  });

  it('refuses an unclosed fence or unreadable JSON, naming its line', () => {
    expect(refusedAt(() => readBody('Text\n\n```block\n{}', 5))).toEqual(['invalid_file', 7]);
    expect(refusedAt(() => readBody('```block\n{nope\n```'))).toEqual(['invalid_file', 1]);
  });
});

describe('front matter', () => {
  it('reads the subset: scalars, quotes, JSON, flow lists, one level of lists and maps', () => {
    const text = [
      '---',
      '# a comment',
      'title: Install it # a note',
      'quoted: "a \\"b\\" c"',
      "single: 'it''s'",
      'yes: true',
      'no: false',
      'none: null',
      'tilde: ~',
      'count: -12.5',
      'zero: 0',
      'big: 0123',
      'json: {"a": [1, 2]}',
      'flow: [a, 2, "c", true]',
      'empty: []',
      '',
      'tags:',
      '  - one',
      '  -',
      'fields:',
      '  order: 3',
      '  label: Hello',
      'nothing:',
      '---',
      'Body',
    ].join('\n');
    expect(readFrontMatter(text)).toEqual({
      data: {
        title: 'Install it',
        quoted: 'a "b" c',
        single: "it's",
        yes: true,
        no: false,
        none: null,
        tilde: null,
        count: -12.5,
        zero: 0,
        big: '0123',
        json: { a: [1, 2] },
        flow: ['a', 2, 'c', true],
        empty: [],
        tags: ['one', ''],
        fields: { order: 3, label: 'Hello' },
        nothing: null,
      },
      body: 'Body',
      bodyLine: 25,
    });
  });

  it('refuses what the subset doesn’t take, naming the line', () => {
    const at = (...lines: string[]) =>
      refusedAt(() => readFrontMatter(['---', ...lines, '---'].join('\n')));
    expect(refusedAt(() => readFrontMatter('title: x'))).toEqual(['invalid_file', 1]);
    expect(refusedAt(() => readFrontMatter('---\ntitle: x'))).toEqual(['invalid_file', 1]);
    expect(at('  - orphan')).toEqual(['invalid_file', 2]);
    expect(at('a: 1', 'a: 2')).toEqual(['invalid_file', 3]);
    expect(at('constructor: 1', 'constructor: 2')).toEqual(['invalid_file', 3]);
    expect(at('no colon')).toEqual(['invalid_file', 2]);
    expect(at(': x')).toEqual(['invalid_file', 2]);
    expect(at('bad key!: x')).toEqual(['invalid_file', 2]);
    expect(at('path:/docs')).toEqual(['invalid_file', 2]);
    expect(at('text: |')).toEqual(['invalid_file', 2]);
    expect(at('ref: *anchor')).toEqual(['invalid_file', 2]);
    expect(at('q: "open')).toEqual(['invalid_file', 2]);
    expect(at("q: 'open")).toEqual(['invalid_file', 2]);
    expect(at("q: '")).toEqual(['invalid_file', 2]);
    expect(at("q: 'it's'")).toEqual(['invalid_file', 2]);
    expect(at('j: {not json}')).toEqual(['invalid_file', 2]);
    expect(at('f: [a, [b]]')).toEqual(['invalid_file', 2]);
    expect(at('f: [a, {b}]')).toEqual(['invalid_file', 2]);
    expect(at('m:', '  a: 1', '  - b')).toEqual(['invalid_file', 4]);
    expect(at('l:', '  - b', '  a: 1')).toEqual(['invalid_file', 4]);
    expect(at('m:', '  a:')).toEqual(['invalid_file', 3]);
    expect(at('m:', '  a: 1', '  a: 2')).toEqual(['invalid_file', 4]);
  });

  it('reads every JSON number as a number, and writes each back as it was', () => {
    const numbers = [0.30000000000000004, 1e21, 1234567890123456, 1e-7, -0, 1.5e300, -12];
    const data = Object.fromEntries(numbers.map((n, i) => [`n${i}`, n]));
    const text = writeFrontMatter({ ...data, fields: { zero: -0, tiny: 1e-7 } });
    expect(text).toContain('n1: 1e+21\nn2: 1234567890123456\nn3: 1e-7\nn4: -0\n');
    const read = readFrontMatter(text).data;
    for (const [i, n] of numbers.entries()) expect(Object.is(read[`n${i}`], n), `n${i}`).toBe(true);
    expect(Object.is((read.fields as { zero: number }).zero, -0)).toBe(true);
    const plain = readFrontMatter('---\na: 1E5\nb: 2.5e-3\nc: 1e999\nd: 01\ne: 1.\n---').data;
    expect({ ...plain }).toEqual({ a: 1e5, b: 2.5e-3, c: '1e999', d: '01', e: '1.' });
  });

  it('takes any name, prototype names too, as a plain own key, polluting nothing', () => {
    const names = ['constructor', 'toString', 'hasOwnProperty', '__proto__'];
    const text = [
      '---',
      ...names.map((n) => `${n}: 1`),
      'fields:',
      ...names.map((n) => `  ${n}: 2`),
      '---',
    ];
    const { data } = readFrontMatter(text.join('\n'));
    for (const n of names) {
      expect(Object.hasOwn(data, n) && data[n]).toBe(1);
      expect(
        Object.hasOwn(data.fields as object, n) && (data.fields as Record<string, number>)[n],
      ).toBe(2);
    }
    expect(({} as Record<string, unknown>).constructor).toBe(Object);
    const [entry] = readFiles('markdown', [
      {
        name: 'a.md',
        text: ['---', 'path: /a', 'title: A', ...text.slice(text.indexOf('fields:')), ''].join(
          '\n',
        ),
      },
    ]);
    expect(Object.keys(entry?.record?.fields ?? {})).toEqual(names);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it('writes values as JSON, a map of plain names one level down, and reads them back', () => {
    const data = {
      title: 'Say "hi": #1',
      n: 2,
      none: null,
      gone: undefined,
      list: ['a', 1],
      fields: { order: 1, nested: { deep: [true] } },
      odd: { 'not a key': 1 },
      empty: {},
    };
    const text = writeFrontMatter(data);
    expect(text).toContain('fields:\n  order: 1\n  nested: {"deep":[true]}\n');
    expect(text).toContain('odd: {"not a key":1}');
    const { gone: _gone, ...kept } = data;
    expect(readFrontMatter(`${text}\n`).data).toEqual(kept);
  });
});

const exported: ExportedRecord = {
  kind: 'doc',
  locale: 'en',
  key: 'docs.install',
  path: '/docs/install',
  title: 'Install',
  summary: 'How to',
  status: 'published',
  version: 'live',
  fields: { order: 1 },
  body: [p('Hello')],
};

describe('files', () => {
  it('writes Markdown a file a record and JSON one file, and reads both back', () => {
    const root = { ...exported, kind: 'page', key: 'index', path: '/', summary: undefined };
    const md = writeFiles('markdown', [exported, root]);
    expect(md.map((f) => f.name)).toEqual(['doc/en/docs/install.md', 'page/en/index.md']);
    expect(md[0]?.text).toBe(
      '---\nkind: "doc"\nlocale: "en"\nkey: "docs.install"\npath: "/docs/install"\ntitle: "Install"\nsummary: "How to"\nstatus: "published"\nversion: "live"\nfields:\n  order: 1\n---\n\nHello\n',
    );
    const [first] = readFiles('markdown', [
      { ...md[0], text: md[0]?.text.replaceAll('\n', '\r\n') } as never,
    ]);
    expect(first).toEqual({ ref: 'doc/en/docs/install.md', record: exported });
    const json = writeFiles('json', [exported]);
    expect(readFiles('json', json)).toEqual([{ ref: 'records.json#0', record: exported }]);
  });

  it('refuses a bad file or record for itself, and too many records in all', () => {
    const entries = readFiles('json', [
      {
        name: 'a.json',
        text: '{"records": [{"title": "x"}, {"path": "/a", "title": "A", "extra": 1}]}',
      },
      { name: 'b.json', text: '[]' },
      { name: 'c.json', text: '{nope' },
      { name: 'd.json', text: `{"records": [${'['.repeat(40)}${']'.repeat(40)}]}` },
    ]);
    expect(entries.map((e) => [e.ref, e.refused?.code])).toEqual([
      ['a.json#0', 'invalid_record'],
      ['a.json#1', 'invalid_record'],
      ['b.json', 'invalid_file'],
      ['c.json', 'invalid_file'],
      ['d.json#0', 'invalid_record'],
    ]);
    expect(entries[0]?.refused?.details).toEqual({
      issues: [{ path: 'path', message: expect.any(String) }],
    });
    const many = `{"records": [${Array(300).fill('{}').join(',')}]}`;
    const twice = [
      { name: 'a.json', text: many },
      { name: 'b.json', text: many },
    ];
    expect(refusedAt(() => readFiles('json', twice))).toEqual(['too_many_records', undefined]);
  });
});

describe('the readers at the size cap', () => {
  const bounded = (text: string) => {
    expect(text.length).toBeLessThanOrEqual(MAX_IMPORT_CHARS);
    const started = performance.now();
    for (const format of ['markdown', 'json'] as const) readFiles(format, [{ name: 'big', text }]);
    return performance.now() - started;
  };
  const N = MAX_IMPORT_CHARS - 100;
  const cases = {
    'one long front matter line': `---\nt: ${'a: #'.repeat(N / 4)}\n---\n`,
    'a flow list of many items': `---\nt: [${'a,'.repeat(N / 2)}]\n---\n`,
    'many quotes': `---\nt: '${"''".repeat(N / 2)}'\n---\n`,
    'nested brackets': `---\nt: ${'['.repeat(N / 2)}\n---\n`,
    'a body of hashes': `---\nt: x\n---\n${'#'.repeat(N)}`,
    'headings with ids': `---\nt: x\n---\n${'## a {#b} {#'.repeat(N / 12)}}`,
    'image openers': `---\nt: x\n---\n${'![](upload:'.repeat(N / 11)})`,
    'many fences': `---\nt: x\n---\n${'```block\n{}\n```\n'.repeat(N / 16)}`,
    'deep JSON in a fence': `---\nt: x\n---\n\`\`\`block\n${'['.repeat(N / 2)}${']'.repeat(N / 2 - 10)}\n\`\`\``,
    'many lines': `---\n${'\n'.repeat(N / 2)}---\n${'\r\n'.repeat(N / 4)}`,
  };
  for (const [name, text] of Object.entries(cases)) {
    it(`reads ${name} in linear time`, () => {
      expect(bounded(text)).toBeLessThan(2_000);
    });
  }
});
