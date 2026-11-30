import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { AgentMarkdown } from './AgentMarkdown.tsx';
import { blocks } from './markdown-blocks.ts';
import { inline } from './markdown-inline.tsx';

function table(columns: number, rows: number, short = false): string {
  return [
    `|${Array(columns).fill('h').join('|')}|`,
    `|${Array(columns).fill('---').join('|')}|`,
    ...Array(rows).fill(short ? '|x|' : `|${Array(columns).fill('x').join('|')}|`),
  ].join('\n');
}

function render(text: string): string {
  return renderToStaticMarkup(
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
      <AgentMarkdown text={text} />
    </I18nProvider>,
  );
}

const linearRegexes = ['["\'&<>]', '^\\s*```', '[\\r\\u2028\\u2029]'];

/** Runs fn, recording the regexes that read a 1,000+ character text and how far indexOf scans. */
function measured<T>(fn: () => T) {
  const exec = RegExp.prototype.exec;
  const indexOf = String.prototype.indexOf;
  const regexes: string[] = [];
  let scanned = 0;
  RegExp.prototype.exec = function (this: RegExp, text: string) {
    if (text.length >= 1000) regexes.push(this.source);
    return exec.call(this, text);
  } as typeof RegExp.prototype.exec;
  String.prototype.indexOf = function (this: string, search: string, from = 0) {
    const found = indexOf.call(this, search, from);
    if (this.length >= 1000) scanned += (found < 0 ? this.length : found) - from;
    return found;
  };
  try {
    return { html: fn(), regexes, scanned };
  } finally {
    RegExp.prototype.exec = exec;
    String.prototype.indexOf = indexOf;
  }
}

describe('agent table expansion limits', () => {
  it.each([
    ['the 400 by 400 short-row attack', table(400, 400, true)],
    ['too many columns', table(21, 1)],
    ['too many rows', table(1, 201)],
    ['too many cells including the header', table(20, 100, true)],
    ['an oversized body row', `${table(2, 1)}\n|${Array(21).fill('x').join('|')}|`],
  ])('preserves %s entirely as literal paragraph text', (_name, source) => {
    expect(blocks(source)).toEqual([{ kind: 'literal', lines: source.split('\n') }]);
    const html = render(source);
    expect(html).not.toContain('<table');
    expect(html).toContain(`>${source}</p>`);
  });

  it.each([
    ['20 columns and exactly 2,000 cells', 20, 99],
    ['exactly 200 body rows', 1, 200],
  ])('renders %s without losing padded cells', (_name, columns, rows) => {
    const source = table(columns, rows, true);
    const parsed = blocks(source);
    expect(parsed).toEqual([
      {
        kind: 'table',
        header: Array(columns).fill('h'),
        rows: Array.from({ length: rows }, () => ['x', ...Array(columns - 1).fill('')]),
      },
    ]);
    const html = render(source);
    expect(html.match(/<table /g)).toHaveLength(1);
    expect(html.match(/<th /g)).toHaveLength(columns);
    expect(html.match(/<td /g)).toHaveLength(columns * rows);
  });

  it('keeps rejected tables whole and resumes at a following heading, fence and valid table', () => {
    const source = table(21, 2);
    const parsed = blocks(`${source}\n# Next\n\`\`\`\n| code |\n\`\`\`\n${table(2, 1)}`);
    expect(parsed).toEqual([
      { kind: 'literal', lines: source.split('\n') },
      { kind: 'heading', level: 1, text: 'Next' },
      { kind: 'code', lines: ['| code |'] },
      { kind: 'table', header: ['h', 'h'], rows: [['x', 'x']] },
    ]);
  });
});

describe('linear untrusted Markdown rendering', () => {
  it.each([
    ['stray tag openers', '<'.repeat(131072), false],
    ['unfinished tags', '<a '.repeat(43691), false],
    ['unfinished labels', '['.repeat(131072), false],
    ['backticks', '`'.repeat(131072), false],
    ['unfinished link destinations', '[a]('.repeat(32768), false],
    ['heading whitespace', `# a${' '.repeat(131072)}x`, true],
    ['list whitespace', `- ${' '.repeat(131072)}a\u2028b`, true],
  ] as const)(
    'renders %s in bounded work without interpreting raw input',
    (_name, source, block) => {
      // The deterministic bound verify holds: only these linear regexes may read the hostile text
      // (React's escape, the code-fence test, the line-break test), each at most twice, and a
      // delimiter search scans at most a few times the text. The old backtracking regexes and
      // uncached searches break it. The clock check is the APE_PERF run below.
      const { html, regexes, scanned } = measured(() =>
        block ? render(source) : renderToStaticMarkup(<div>{inline(source)}</div>),
      );
      expect(regexes.every((regex) => linearRegexes.includes(regex))).toBe(true);
      expect(regexes.length).toBeLessThanOrEqual(3);
      expect(scanned).toBeLessThanOrEqual(3 * source.length);
      expect(html).toContain(source.replaceAll('<', '&lt;').replace(/^# /, ''));
      expect(html).not.toMatch(/<(a|script|img)[ >]/);
    },
  );

  it.skipIf(process.env.APE_PERF !== '1').each([
    ['stray tag openers', '<'.repeat(131072)],
    ['unfinished labels', '['.repeat(131072)],
    ['unfinished link destinations', '[a]('.repeat(32768)],
  ])('renders %s in under 500 ms (APE_PERF=1)', (_name, source) => {
    render('Warm up the renderer.');
    const started = performance.now();
    renderToStaticMarkup(<div>{inline(source)}</div>);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('marks real inert tags as untranslated text but leaves empty/stray angle brackets literal', () => {
    const html = render('before <b>raw</b> after');
    expect(html).toContain('<span translate="no">before &lt;b&gt;raw&lt;/b&gt; after</span>');
    expect(render('<<>')).toContain('<span translate="no">&lt;&lt;&gt;</span>');
    expect(render('<> <')).toContain('<p style="margin:0;white-space:pre-wrap">&lt;&gt; &lt;</p>');
  });

  it('preserves inline precedence, nested labels and incomplete markers', () => {
    const html = renderToStaticMarkup(
      <div>{inline('[[**bold** and *soft*](/plan) `**code**` [empty]() **open\nnext**')}</div>,
    );
    expect(html).toContain('[<strong>bold</strong> and <em>soft</em></a>');
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('>**code**</code>');
    expect(html).toContain('[empty]() **open\nnext**');
    expect(html.match(/<strong>/g)).toHaveLength(1);
    expect(renderToStaticMarkup(<div>{inline('**a\rb**')}</div>)).not.toContain('<strong>');
  });
});
