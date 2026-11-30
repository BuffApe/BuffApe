import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioCatalog } from '../../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import { details } from './fixtures.ts';
import { journey } from './journeys.ts';
import { act, type State, seed } from './store.ts';
import { DetailsView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s saved plan details', (locale) => {
  const translator = createI18n({ catalogs: [studioCatalog, { en, es }], locale, pseudo: true });
  const t = translator.forLocale(locale);
  const words = locale === 'es' ? es : en;
  const render = (state: State) =>
    renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <DetailsView store={seed(state)} saved={details(state, t)} onAction={() => {}} />
      </I18nProvider>,
    );
  it('opens C-001 with every saved change section and literal source path', () => {
    const html = render('complete');
    for (const key of ['goal', 'scope', 'screens', 'data', 'steps', 'checks']) {
      expect(html).toContain(`id="fu34-change-${key}"`);
    }
    expect(html).toContain(words['fu34.goalCopy']);
    expect(html).toContain(words['fu34.check2']);
    expect(html).toContain('plan/changes/C-001-late-cancellation.md');
    expect(html).toContain('aria-expanded="true"');
  });
  it('identifies base, numbered main steps, alternate, failure and final outcome separately', () => {
    const html = render('complete');
    for (const key of ['base', 'steps', 'alternate', 'failure', 'end']) {
      expect(html).toContain(`id="fu34-journey-${key}"`);
    }
    expect(html).toContain(words['fu34.failureCopy']);
    expect(html).toContain(words['fu34.endCopy']);
    expect(html.match(/<ol /g)).toHaveLength(2);
    expect(html.match(/<li /g)).toHaveLength(5);
  });
  it('omits absent and empty sections without borrowing complete sample content', () => {
    const html = render('partial');
    for (const key of ['screens', 'data']) expect(html).not.toContain(`id="fu34-change-${key}"`);
    for (const key of ['alternate', 'end']) expect(html).not.toContain(`id="fu34-journey-${key}"`);
    for (const key of ['screensCopy', 'dataCopy', 'alternateCopy', 'endCopy']) {
      expect(html).not.toContain(words[`fu34.${key}` as keyof typeof words]);
    }
    expect(html.match(/role="note"/g)).toHaveLength(2);
    expect(html).toContain(words['fu34.failureCopy']);
  });
  it('keeps long prose and source paths intact, with wrapping rather than truncation', () => {
    const html = render('long');
    expect(html).toContain(words['fu34.longCopy']);
    expect(html).toContain(details('long', t).change.file);
    expect(html).toContain(details('long', t).journey.file);
    expect(html).toContain('overflow-wrap:anywhere');
    expect(html).not.toContain('text-overflow:ellipsis');
  });
  it('keeps closed details out of the document until opened', () => {
    const html = render('closed');
    expect(html).not.toContain(words['fu34.goalCopy']);
    expect(html).not.toContain(words['fu34.failureCopy']);
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
  });
  it('replays opening both cards and lets a person close either one independently', () => {
    const base = seed(journey.base);
    const opened = journey.steps.reduce(act, base);
    expect(opened).toEqual({ state: 'closed', changeOpen: true, journeyOpen: true });
    expect(base.changeOpen).toBe(false);
    expect(act(opened, { type: 'change' })).toEqual({ ...opened, changeOpen: false });
    expect(act(opened, { type: 'show', state: 'partial' })).toEqual(seed('partial'));
  });
});
