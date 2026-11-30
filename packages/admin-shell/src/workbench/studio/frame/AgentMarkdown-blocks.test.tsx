import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { AgentMarkdown } from './AgentMarkdown.tsx';
import { PanelMessage } from './PanelMessage.tsx';

function show(children: ReactNode, locale = 'en') {
  return render(
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale, pseudo: true })}>
      {children}
    </I18nProvider>,
  );
}

describe('served structured agent replies', () => {
  it('renders six adjacent semantic headings with inline formatting and closing markers', () => {
    show(
      <AgentMarkdown
        text={'# **Plan** ###\r\n## Next\r\n### *Check*\r\n#### Four\r\n##### Five\r\n###### Six'}
      />,
    );
    for (let level = 1; level <= 6; level++)
      expect(screen.getByRole('heading', { level })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Plan' }).querySelector('strong')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Check' }).querySelector('em')).toBeTruthy();
  });

  it.each(['en', 'es', 'en-XA', 'ar-XB'])(
    '%s exposes scoped table cells and translated scrolling help',
    (locale) => {
      show(
        <AgentMarkdown
          text={'Milestone | Result\n--- | :---:\n**First** | `ready`\nSecond |\n\nAfter'}
        />,
        locale,
      );
      const t = createI18n({ catalogs: [studioCatalog], locale, pseudo: true }).forLocale(locale);
      const region = screen.getByRole('region', { name: t('studio.frame.panel.tableRegion') });
      expect(region.tabIndex).toBe(0);
      expect(screen.getByRole('table', { name: t('studio.frame.panel.tableHelp') })).toBeTruthy();
      for (const header of screen.getAllByRole('columnheader'))
        expect(header.getAttribute('scope')).toBe('col');
      expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
        'First',
        'ready',
        'Second',
        '',
      ]);
      expect(within(region).getByText('First').tagName).toBe('STRONG');
      expect(within(region).getByText('ready').tagName).toBe('CODE');
    },
  );

  it('keeps fences literal before and after a table, including an unfinished fence', () => {
    const { container } = show(
      <AgentMarkdown
        text={
          '```\n# Literal\n| A | B |\n| --- | --- |\n```\n\n# Real\n| A | B |\n| --- | --- |\n| one | two |\n```\n## Still code\n| literal |'
        }
      />,
    );
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(container.querySelectorAll('pre code')).toHaveLength(2);
    expect(container.querySelector('pre code')?.textContent).toBe(
      '# Literal\n| A | B |\n| --- | --- |',
    );
    expect(container.querySelectorAll('pre code')[1]?.textContent).toBe(
      '## Still code\n| literal |',
    );
  });

  it('keeps HTML and unsafe links inert inside the new block types, preserving the allowlist', () => {
    const { container } = show(
      <AgentMarkdown
        text={
          '# <img src=x onerror=alert(1)>\n| Input | Output |\n| --- | --- |\n| <svg onload=alert(1)> | [bad](javascript:bad) [data](data:text/html,bad) [host](//example.test) |\n| <script>bad</script> | [space](https://example.test/a b) [slash](https://example.test/\\bad) [control](https://example.test/\u0001bad) |\n| [web](https://example.test) | [mail](mailto:a@example.test) [local](/plan) [anchor](#plan) |'
        }
      />,
    );
    const table = screen.getByRole('table');
    expect(container.querySelector('img, svg, script')).toBeNull();
    expect(screen.getByRole('heading').textContent).toBe('<img src=x onerror=alert(1)>');
    expect(
      within(table)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['https://example.test', 'mailto:a@example.test', '/plan', '#plan']);
    expect(table.textContent).toContain('[bad](javascript:bad)');
    expect(table.textContent).toContain('<script>bad</script>');
  });

  it('contains wide replies in a full-width card with visible scroll edges and touch-sized links', () => {
    const { container } = show(
      <ol>
        <PanelMessage
          m={{
            from: 'agent',
            text: '| A | B | C | D | E |\n| --- | --- | --- | --- | --- |\n| [go](/plan) | two | three | four | five |',
          }}
        />
      </ol>,
    );
    const table = screen.getByRole('table');
    const region = screen.getByRole('region');
    const card = container.querySelector('li > div') as HTMLElement;
    expect(card.style.inlineSize).toBe('100%');
    expect(card.style.minInlineSize).toBe('0px');
    expect(card.style.boxSizing).toBe('border-box');
    expect(container.querySelector('li')?.style.gridTemplateColumns).toBe('minmax(0, 1fr)');
    expect(container.querySelector('li')?.style.paddingInlineEnd).toBe('0px');
    expect(region.style.overflowX).toBe('auto');
    expect(region.style.borderInline).toBe(
      'var(--border-width-hairline) solid var(--border-default)',
    );
    expect(table.style.minInlineSize).toBe('max-content');
    expect(screen.getByRole('link').style.minBlockSize).toBe('var(--target)');
    expect(screen.getByRole('link').style.minInlineSize).toBe('var(--target)');
  });
});
