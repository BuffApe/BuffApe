import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioCatalog } from '../../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import { blocks } from './blocks.ts';
import { replyText } from './fixtures.ts';
import { journey } from './journeys.ts';
import { Markdown } from './Markdown.tsx';
import { seed } from './seeds.ts';
import { act } from './store.ts';
import en from './words.en.ts';
import es from './words.es.ts';

function render(text: string, locale = 'en') {
  return renderToStaticMarkup(
    <I18nProvider
      translator={createI18n({ catalogs: [studioCatalog, { en, es }], locale, pseudo: true })}
    >
      <Markdown text={text} />
    </I18nProvider>,
  );
}

describe.each(['en', 'es'])('%s structured reply', (locale) => {
  const words = locale === 'es' ? es : en;
  const t = createI18n({ catalogs: [{ en, es }] }).forLocale(locale);
  it('exposes all six heading levels with inline emphasis and existing lists', () => {
    const html = render(replyText('headings', t), locale);
    for (let level = 1; level <= 6; level++) expect(html).toContain(`<h${level} `);
    expect(html).toContain('<strong>');
    expect(html).toContain('<em>');
    expect(html).toContain('<ul ');
    expect(html).not.toContain('## ');
  });
  it('exposes a table, scoped headers and the audit example cells', () => {
    const html = render(replyText('table', t), locale);
    expect(html).toContain('<table ');
    expect(html.match(/<th /g)).toHaveLength(2);
    expect(html.match(/<td /g)).toHaveLength(4);
    expect(html).toContain('scope="col"');
    expect(html).toContain(words['fu33.tableHelp']);
    expect(html).toContain('overflow-x:auto');
  });
  it('keeps fenced headings and pipes as code beside a five-column milestone table', () => {
    const html = render(replyText('long', t), locale);
    expect(html.match(/<table /g)).toHaveLength(1);
    expect(html.match(/<th /g)).toHaveLength(5);
    expect(html).toMatch(/<code translate="no"># /);
    expect(html).toContain('| --- | --- |');
  });
  it('never parses raw HTML or activates unsafe links, even in cells', () => {
    const html = render(replyText('malicious', t), locale);
    expect(html).not.toMatch(/<(img|script|svg)[ >]/);
    expect(html).toContain('&lt;img');
    expect(html).toContain('&lt;svg');
    expect(html).not.toMatch(/href="(?:javascript|data|\/\/)/i);
    expect(html.match(/<a /g)).toHaveLength(3);
    expect(html).toContain('href="https://example.test/guide"');
    expect(html).toContain('href="mailto:hello@example.test"');
    expect(html).toContain('href="#sample-reply"');
    expect(html).toContain('<table ');
  });
});

it('keeps the small existing subset and incomplete table text readable', () => {
  const html = render('first\nsecond\n\n1. **one**\n2. `two`\n\n| A | B |\n| -- | --- |');
  expect(html).toContain('first\nsecond');
  expect(html).toContain('<ol ');
  expect(html).toContain('<strong>one</strong>');
  expect(html).toContain('<code translate="no"');
  expect(html).not.toContain('<table ');
});
it('rejects whitespace, backslash and control-character links', () => {
  const html = render(
    '[a](https://example.test/a b) [b](https://example.test/\\evil) [c](https://example.test/\u0001bad)',
  );
  expect(html).not.toContain('<a ');
});
it('accepts CRLF, adjacent headings, no outer pipes, short rows and an unclosed fence', () => {
  const parsed = blocks(
    '# Title\r\n## Next\r\nA | B\r\n--- | :---:\r\nonly |\r\n\r\n```\r\n| literal |',
  );
  expect(parsed).toEqual([
    { kind: 'heading', level: 1, text: 'Title' },
    { kind: 'heading', level: 2, text: 'Next' },
    { kind: 'table', header: ['A', 'B'], rows: [['only', '']] },
    { kind: 'code', lines: ['| literal |'] },
  ]);
});
it('replays the synthetic reading journey from its named base', () => {
  let store = seed(journey.base);
  const visited = [store.state];
  for (const action of journey.steps) {
    store = act(store, action);
    visited.push(store.state);
  }
  expect(visited).toEqual(['headings', 'table', 'long', 'malicious']);
});
