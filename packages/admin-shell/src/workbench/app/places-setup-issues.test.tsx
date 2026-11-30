import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioLater } from '../../../../../apps/playground/prototype/studio-later-sample.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { IssuesPage } from '../studio/run/IssuesPage.tsx';
import { SetupPage } from '../studio/run/SetupPage.tsx';
import { type HostParts, StudioPlaces } from './places.ts';

const state: StudioState = {
  product: { name: 'Local product', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};
const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
const normalize = (html: string) => html.replace(/_R_[a-z0-9]+_/g, 'react-id');
const here = (id: string) => ({ id, draw: () => <p>Added at {id}</p> });

const pages = {
  'served setup': <SetupPage setup={studioLater.setup} runs={{}} />,
  'drawn setup': <SetupPage setup={studioLater.setup} />,
  issues: <IssuesPage issues={studioLater.issues} />,
};

function view(ui: React.ReactNode, parts?: HostParts) {
  return (
    <I18nProvider translator={translator}>
      <StudioPlaces state={state} parts={parts} page="setup">
        {ui}
      </StudioPlaces>
    </I18nProvider>
  );
}

describe('setup.end', () => {
  it.each(['served setup', 'drawn setup'] as const)('is the last thing on %s', (name) => {
    const { container } = render(view(pages[name], { 'setup.end': [here('billing')] }));
    const place = container.querySelector('[data-studio-place="setup.end"]');
    expect(place?.getAttribute('data-host-part')).toBe('billing');
    expect(screen.getByText('Added at billing')).toBeTruthy();
    // Nothing of the page's own content follows it.
    const content = place?.parentElement as HTMLElement;
    expect(content.lastElementChild).toBe(place);
    // The page's last panel comes before it.
    const panels = [...content.querySelectorAll('section')];
    const last = panels[panels.length - 1] as HTMLElement;
    expect(last.compareDocumentPosition(place as Element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('draws the served Backups panel before the host section', () => {
    const { container } = render(view(pages['served setup'], { 'setup.end': [here('billing')] }));
    const place = container.querySelector('[data-studio-place="setup.end"]') as Element;
    const backups = screen.getByText('ape backup list');
    expect(backups.compareDocumentPosition(place)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe('issues.top', () => {
  it('is drawn above the tabs, inside the page content', () => {
    const { container } = render(view(pages.issues, { 'issues.top': [here('summary')] }));
    const place = container.querySelector('[data-studio-place="issues.top"]') as Element;
    expect(place.getAttribute('data-host-part')).toBe('summary');
    const tabs = screen.getByRole('tablist');
    expect(place.compareDocumentPosition(tabs)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(place.parentElement).toBe(tabs.parentElement);
  });
});

describe('a host that registers nothing for the two new places', () => {
  it.each(Object.keys(pages) as (keyof typeof pages)[])('keeps the %s DOM exactly', (name) => {
    const bare = renderToStaticMarkup(
      <I18nProvider translator={translator}>{pages[name]}</I18nProvider>,
    );
    // The committed snapshot pins today's DOM, so a wrapper or spacing added for the place fails.
    expect(normalize(bare)).toMatchSnapshot();
    for (const parts of [undefined, {}, { 'setup.end': [], 'issues.top': [] }]) {
      const hosted = renderToStaticMarkup(view(pages[name], parts));
      expect(normalize(hosted)).toBe(normalize(bare));
      expect(hosted).not.toContain('data-studio-place="setup.end"');
      expect(hosted).not.toContain('data-studio-place="issues.top"');
    }
  });

  it('draws a part at the other page only when registered there', () => {
    const only = { 'setup.end': [here('billing')] };
    expect(renderToStaticMarkup(view(pages.issues, only))).not.toContain('Added at billing');
    expect(renderToStaticMarkup(view(pages['drawn setup'], only))).toContain('Added at billing');
  });
});

describe('data places', () => {
  it('cannot be registered as host parts', () => {
    // @ts-expect-error a host does not draw into a data place
    const parts: HostParts = { 'work.changes': [here('x')] };
    // @ts-expect-error a host does not draw into a data place
    const other: HostParts = { 'issues.source': [here('x')] };
    expect([parts, other]).toHaveLength(2);
  });
});
