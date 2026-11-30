import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { AgentMarkdown } from './AgentMarkdown.tsx';
import { blocks } from './markdown-blocks.ts';

const payload = '[VISIBLE](/hidden-destination) **bold**';
const small = 'a|b\n---|---\nx|y';
const pair = (cell: string) => `a|b\n---|---\n${cell}|y`;
const wide = (cell: string) =>
  [
    Array(21).fill('h').join('|'),
    Array(21).fill('---').join('|'),
    [cell, ...Array(20).fill('x')].join('|'),
  ].join('\n');
// 20 columns * (74 body rows + the header) = 1,500 padded cells per table.
const halfBudget = [
  Array(20).fill('h').join('|'),
  Array(20).fill('---').join('|'),
  ...Array(74).fill('|x|'),
].join('\n');

function render(source: string): string {
  return renderToStaticMarkup(
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale: 'en' })}>
      <AgentMarkdown text={source} />
    </I18nProvider>,
  );
}

function dom(html: string): HTMLDivElement {
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

describe('complete literal fallback for rejected tables', () => {
  it('preserves every cell when 200 rows are wider than their two-column header', () => {
    const source = [
      'a|b',
      '---|---',
      ...Array.from({ length: 200 }, (_, row) =>
        Array.from({ length: 20 }, (_, column) => `row${row}cell${column}`).join('|'),
      ),
    ].join('\n');
    const container = dom(render(source));
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).toBe(source);
    expect(container.textContent).toContain('row199cell19');
  });

  it.each([
    ['oversized', '', wide(payload)],
    ['ragged', '', `a|b\n---|---\n${payload}|y|last`],
    ['over the table-count budget', `${Array(40).fill(small).join('\n\n')}\n\n`, pair(payload)],
    ['over the cell budget', `${halfBudget}\n\n${halfBudget}\n\n`, pair(payload)],
  ])(
    'renders an %s table as literal source, including link destinations and emphasis markers',
    (_name, prefix, source) => {
      const container = dom(render(prefix + source));
      const literal = container.querySelector('p[translate="no"]');
      expect(literal?.textContent).toBe(source);
      expect(literal?.querySelector('a, strong, em, code, table')).toBeNull();
      expect(literal?.textContent).toContain(payload);
      expect(literal?.textContent).toContain('/hidden-destination');
    },
  );

  it('does not decode entities or interpret HTML in rejected source', () => {
    const source = wide('&amp; &lt; &#65; <img src=x onerror=alert(1)>');
    const container = dom(render(source));
    expect(container.textContent).toBe(source);
    expect(container.querySelector('table, img, a, strong')).toBeNull();
    expect(container.querySelector('p')?.style.whiteSpace).toBe('pre-wrap');
  });
});

describe('whole-reply table budgets', () => {
  it('accepts exactly 3,000 cells including padding, then preserves the next table literally', () => {
    const parsed = blocks(`${halfBudget}\n\n${halfBudget}\n\n${small}`);
    expect(parsed.map((block) => block.kind)).toEqual(['table', 'table', 'literal']);
    const container = dom(render(`${halfBudget}\n\n${halfBudget}\n\n${small}`));
    expect(container.querySelectorAll('table')).toHaveLength(2);
    expect(container.querySelectorAll('th, td')).toHaveLength(3000);
    expect(container.querySelector('p[translate="no"]')?.textContent).toBe(small);
    // Budgets belong to one reply; rendering the next reply starts fresh.
    expect(blocks(small)[0]?.kind).toBe('table');
  });

  it('does not spend the reply budget on rejected oversized or ragged candidates', () => {
    const source = `${wide(payload)}\n\na|b\n---|---\nx|y|z\n\n${Array(41).fill(small).join('\n\n')}`;
    const parsed = blocks(source);
    expect(parsed.filter((block) => block.kind === 'table')).toHaveLength(40);
    expect(parsed.filter((block) => block.kind === 'literal')).toHaveLength(3);
    expect(parsed.at(-1)).toEqual({ kind: 'literal', lines: small.split('\n') });
  });

  const sample = `${small}\n\n`;
  const reply = sample.repeat(Math.ceil(131072 / sample.length)).slice(0, 131072);

  // The rendered counts are the deterministic bound: 8,000+ candidate tables render only 40.
  it('bounds a 131,072-character reply of small tables to 40 tables and 160 cells', () => {
    const html = render(reply);
    expect(html.match(/<table /g)).toHaveLength(40);
    expect(html.match(/<(?:th|td) /g)).toHaveLength(160);
    expect(html).toContain('a|b\n---|---\nx|y</p>');
    expect(blocks(reply).filter((block) => block.kind === 'table')).toHaveLength(40);
  });

  it.skipIf(process.env.APE_PERF !== '1')(
    'renders a 131,072-character reply of small tables in under 400 ms (APE_PERF=1)',
    () => {
      render(small);
      for (let run = 0; run < 3; run++) {
        const started = performance.now();
        render(reply);
        expect(performance.now() - started).toBeLessThan(400);
      }
    },
  );
});
