// The pages that carry the start slice's cards: each card shows only when its prop is given, so
// nothing served changes before the wiring.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioLater } from '../../../../../../apps/playground/prototype/studio-later-sample.ts';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { SetupPage } from '../run/SetupPage.tsx';
import { BrandPage } from './BrandPage.tsx';
import { BriefPage } from './BriefPage.tsx';

afterEach(cleanup);

const renderIn = (ui: React.ReactElement) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};

describe('the cards on the pages', () => {
  it('the Brief draws Not this project only when given, also with no lines', () => {
    const { rerender } = renderIn(<BriefPage sample={studioSample} level="guide" />);
    expect(screen.queryByText('Not this project')).toBeNull();
    const onAddNot = vi.fn();
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
    rerender(
      <I18nProvider translator={translator}>
        <BriefPage sample={studioSample} level="guide" notThis={[]} onAddNot={onAddNot} />
      </I18nProvider>,
    );
    expect(screen.getByText('Not this project')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Add a line' }), {
      target: { value: 'No ads' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAddNot).toHaveBeenCalledWith('No ads');
  });

  it('Brand draws the app icon card only when given', () => {
    const props = { sample: studioSample, level: 'guide' as const, picked: 'calm' };
    const { rerender } = renderIn(<BrandPage {...props} />);
    expect(screen.queryByText('App icon')).toBeNull();
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
    rerender(
      <I18nProvider translator={translator}>
        <BrandPage {...props} icon={{ name: 'Notes' }} />
      </I18nProvider>,
    );
    expect(screen.getByText('App icon')).toBeTruthy();
  });

  it('Setup draws Where it runs above the checks only when given, in both of its forms', () => {
    const where = { name: 'Notes', platforms: { ios: { on: false }, android: { on: false } } };
    const { rerender } = renderIn(<SetupPage setup={studioLater.setup} runs={{}} />);
    expect(screen.queryByText('Where it runs')).toBeNull();
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
    rerender(
      <I18nProvider translator={translator}>
        <SetupPage setup={studioLater.setup} runs={{}} where={where} />
      </I18nProvider>,
    );
    expect(screen.getByText('Where it runs')).toBeTruthy();
    expect(screen.getByText('Unknown')).toBeTruthy();
    rerender(
      <I18nProvider translator={translator}>
        <SetupPage setup={studioLater.setup} where={where} />
      </I18nProvider>,
    );
    expect(screen.getByText('Where it runs')).toBeTruthy();
    expect(screen.getAllByRole('switch')).toHaveLength(3);
  });
});
