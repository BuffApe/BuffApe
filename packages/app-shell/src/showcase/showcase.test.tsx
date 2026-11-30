import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { UnistylesRuntime } from 'react-native-unistyles';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { shellCatalog } from '../catalog.ts';
import en from '../locales/showcase.en.ts';
import es from '../locales/showcase.es.json' with { type: 'json' };
import { configureThemes } from '../themes.ts';
import * as showcase from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const show = (View: ComponentType, locale = 'en') => {
  const translator = createI18n({ catalogs: [shellCatalog], locale });
  return render(
    <I18nProvider translator={translator}>
      <View />
    </I18nProvider>,
  );
};

describe('the showcase of @buffcore/ui', () => {
  const views = Object.entries(showcase) as [string, ComponentType][];

  it('has one view per component', () => {
    expect(views.map(([name]) => name).sort()).toEqual(
      [
        'BannerShowcase',
        'BigChoiceShowcase',
        'ButtonShowcase',
        'ChipShowcase',
        'DeviceCodeShowcase',
        'FrameOptionsShowcase',
        'FrameShowcase',
        'IconShowcase',
        'NotificationListShowcase',
        'OptionListShowcase',
        'PinPadShowcase',
        'ProfileGateShowcase',
        'ProfilePickerShowcase',
        'SettingRowShowcase',
        'SheetShowcase',
        'StepPathShowcase',
        'SwitchShowcase',
        'TextFieldShowcase',
        'TextFieldPillShowcase',
        'TextFieldQuietShowcase',
        'TextShowcase',
        'TextTabularShowcase',
        'TimeSelectShowcase',
      ].sort(),
    );
  });

  it.each(views)('%s draws every state in words from the catalog', (_name, View) => {
    const { container } = show(View);
    expect(container.textContent).not.toMatch(/shell\.showcase\./);
    expect(container.textContent?.length).toBeGreaterThan(0);
  });

  it('draws in Spanish too', () => {
    show(showcase.ButtonShowcase, 'es');
    screen.getAllByText('Guardar');
    show(showcase.FrameShowcase, 'es');
    screen.getByText('Marco');
  });

  it('sets the card fill for the frame options scene and restores it on exit', () => {
    const active = () => UnistylesRuntime.getTheme('neutral-light').color;
    expect(active()['surface-card']).toBeUndefined();
    const { unmount } = show(showcase.FrameOptionsShowcase);
    expect(active()['surface-card']).toBe(active()['surface-panel']);
    unmount();
    expect(active()['surface-card']).toBeUndefined();
  });

  it.each([
    ['en', 'Phone', 'Lightning bolt'],
    ['es', 'Teléfono', 'Rayo'],
  ])('shows phone and zap at every size with %s labels', (locale, phone, zap) => {
    show(showcase.IconShowcase, locale);
    for (const label of [phone, zap]) {
      const icons = screen.getAllByRole('img', { name: label });
      expect(icons.map((icon) => icon.getAttribute('width'))).toEqual(['16', '20', '24']);
    }
  });

  it('has every English string in Spanish', () => {
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
  });
});
