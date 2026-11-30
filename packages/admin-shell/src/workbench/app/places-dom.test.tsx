import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { studioLater } from '../../../../../apps/playground/prototype/studio-later-sample.ts';
import { studioSample } from '../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { StudioLoop } from '../studio/loop/StudioLoop.tsx';
import { StudioLater } from '../studio/work/StudioLater.tsx';
import { StudioHostParts } from './host-parts.tsx';
import { StudioPlaces } from './places.ts';

const state = {
  product: { name: 'Notes', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped' as const, app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};
const normalize = (html: string) => html.replace(/_R_[a-z0-9]+_/g, 'react-id');

describe('the studio without host parts', () => {
  it.each(['brief', 'agents', 'building'] as const)('keeps the %s DOM', (moment) => {
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
    const ui =
      moment === 'building' ? (
        <StudioLater moment={moment} sample={studioLater} layout="wide" />
      ) : (
        <StudioLoop moment={moment} sample={studioSample} layout="wide" />
      );
    const html = renderToStaticMarkup(<I18nProvider translator={translator}>{ui}</I18nProvider>);
    // React's tree-derived useId values change when an empty component is added.
    expect(normalize(html)).toMatchSnapshot();
    for (const parts of [undefined, {}, { 'rail.end': [] }]) {
      const hosted = renderToStaticMarkup(
        <I18nProvider translator={translator}>
          <StudioPlaces state={state} parts={parts} page={moment === 'building' ? 'work' : moment}>
            {ui}
          </StudioPlaces>
        </I18nProvider>,
      );
      expect(normalize(hosted)).toBe(normalize(html));
      for (const sources of [undefined, {}]) {
        const modules = renderToStaticMarkup(
          <I18nProvider translator={translator}>
            <StudioHostParts
              state={state}
              parts={parts}
              sources={sources}
              page={moment === 'building' ? 'work' : moment}
            >
              {ui}
            </StudioHostParts>
          </I18nProvider>,
        );
        expect(normalize(modules)).toBe(normalize(html));
      }
    }
  });
});
