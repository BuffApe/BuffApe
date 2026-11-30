import { createI18n } from '@buffcore/i18n';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { brandProps } from '../../app/loop.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { AppUrl } from '../frame/RealApp.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { BrandPage } from './BrandPage.tsx';

describe.each(['en', 'es'])('%s Brand previews', (locale) => {
  const empty =
    locale === 'es'
      ? 'Las pantallas aparecen aquí cuando tu aplicación responde; iníciala desde Servidor de desarrollo.'
      : 'Screens appear here when your app is responding; start it from Dev server.';

  it.each([false, true])(
    'explains an empty preview only without a source (picked: %s)',
    (picked) => {
      const state = loopFacts();
      expect(state.versions?.[0]?.versions.length).toBeGreaterThan(0);
      const translator = createI18n({ catalogs: [studioCatalog], locale });
      const sample = brandProps(state, (key, values) => translator.t(locale, key, values));
      const draw = (url?: string) => (
        <LoopLocale locale={locale}>
          <AppUrl url={url}>
            <BrandPage sample={sample} level="guide" picked={picked ? 'neutral' : undefined} />
          </AppUrl>
        </LoopLocale>
      );
      const view = render(draw());
      expect(screen.getAllByText(empty)).toHaveLength(picked ? 1 : sample.directions.length);
      // The explanation stays accessible text rather than being hidden inside an image role.
      for (const text of screen.getAllByText(empty))
        expect(text.closest('section[aria-label]')).toBeTruthy();
      expect(view.container.querySelector('iframe')).toBeNull();
      view.rerender(draw('https://preview.example.test'));
      expect(screen.queryByText(empty)).toBeNull();
      expect(view.container.querySelectorAll('iframe')).toHaveLength(
        picked ? 1 : sample.directions.length,
      );
    },
  );

  it.each([false, true])('renders voice entries as list items (picked: %s)', (picked) => {
    const state = loopFacts();
    const items =
      locale === 'es'
        ? ['Palabras sencillas.', 'Frases cortas.', 'Un tono cálido.']
        : ['Plain words.', 'Short sentences.', 'A warm tone.'];
    const translator = createI18n({ catalogs: [studioCatalog], locale });
    const sample = brandProps(state, (key, values) => translator.t(locale, key, values));
    const direction = sample.directions.find((d) => d.id === 'neutral');
    if (!direction) throw new Error('Missing direction');
    direction.voice = items.map((line, index) => `${['-', '*', '3.'][index]} ${line}`).join('\r\n');
    render(
      <LoopLocale locale={locale}>
        <BrandPage sample={sample} level="guide" picked={picked ? 'neutral' : undefined} />
      </LoopLocale>,
    );
    const list = screen.getByRole('list', { name: locale === 'es' ? 'Voz' : 'Voice' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(items);
  });
});
