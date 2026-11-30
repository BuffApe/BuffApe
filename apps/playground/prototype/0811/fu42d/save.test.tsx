import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { journey, replay } from './journeys.ts';
import { seed } from './seeds.ts';
import { act, files } from './store.ts';
import { BrandSaveView } from './View.tsx';
import en from './words.en.ts';
import es from './words.es.ts';

describe.each(['en', 'es'])('%s Brand warning drawing', (locale) => {
  const words = locale === 'es' ? es : en;
  const render = (screen: 'warning' | 'review') =>
    renderToStaticMarkup(
      <I18nProvider translator={createI18n({ catalogs: [{ en, es }], locale, pseudo: true })}>
        <BrandSaveView
          store={seed(screen)}
          onAction={() => {
            throw new Error('Render cannot act');
          }}
        />
      </I18nProvider>,
    );
  it('shows long warning, complete file names, explanation and review action', () => {
    const html = render('warning');
    for (const key of ['fu42.warning', 'fu42.explanation', 'fu42.action'] as const)
      expect(html).toContain(words[key]);
    for (const file of files) expect(html).toContain(file);
    expect(html).toContain('translate="no"');
    expect(html).toContain(new Intl.NumberFormat(locale).format(files.length));
  });
  it('previews the same files without claiming a save or approval', () => {
    expect(act(seed('warning'), 'review')).toEqual(seed('review'));
    const html = render('review');
    expect(html).toContain(words['fu42.review']);
    expect(html).not.toContain(words['fu42.warning']);
    for (const file of files) expect(html).toContain(file);
    expect(act(seed('review'), 'back')).toEqual(seed('warning'));
  });
  it('replays warning, review and return using only synthetic state', () => {
    expect(journey.steps).toEqual(['review', 'back']);
    expect(replay(0)).toEqual(seed('warning'));
    expect(replay(1)).toEqual(seed('review'));
    expect(replay(2)).toEqual(seed('warning'));
  });
});
