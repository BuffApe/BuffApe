// The language select (S11's prototype): the nine languages in their own names and the README's
// order, the current one chosen, in the account menu and the studio's settings only when given.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../i18n/index.ts';
import { OperatorMenuView } from '../shell/OperatorMenuView.tsx';
import { SettingsSheet } from '../workbench/studio/frame/SettingsSheet.tsx';
import { studioCatalog } from '../workbench/studio/i18n/index.ts';
import { chosenLanguage, languageOptions } from './language-options.ts';

const NAMES = [
  'English',
  '中文',
  '日本語',
  '한국어',
  'Español',
  'Français',
  'Português',
  'Türkçe',
  'Русский',
];

afterEach(cleanup);

describe('languageOptions', () => {
  it('names each language in its own words, in the README bar’s order', () => {
    expect(languageOptions().map((o) => o.label)).toEqual(NAMES);
  });

  it('marks a regional code by its base language, and English for any other', () => {
    expect(chosenLanguage('zh-CN')).toBe('zh');
    expect(chosenLanguage('pt-BR')).toBe('pt');
    expect(chosenLanguage('de')).toBe('en');
  });
});

describe.each(['en', 'es'])('%s: the select in the views', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = (key: string) => translator.t(locale, key);
  const wrap = (ui: ReactNode) => render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
  const menu = (language?: { value: string; onChange: (code: string) => void }) =>
    wrap(
      <OperatorMenuView
        name="Olivia"
        email="olivia@example.test"
        roles={[]}
        open
        onToggle={() => {}}
        mode="system"
        onMode={() => {}}
        onSignOut={() => {}}
        {...(language ? { language } : {})}
      />,
    );
  const sheet = (language?: { value: string; onChange: (code: string) => void }) =>
    wrap(
      <SettingsSheet
        level="review"
        product={{ name: 'Notes', branch: 'main', agent: { name: 'Codex', line: '' } }}
        onClose={() => {}}
        onLevel={() => {}}
        {...(language ? { language } : {})}
      />,
    );

  it('the account menu shows the chosen language and sets another', () => {
    const onChange = vi.fn();
    menu({ value: 'ja', onChange });
    const select = screen.getByLabelText(t('admin.menu.language')) as HTMLSelectElement;
    expect(select.value).toBe('ja');
    fireEvent.change(select, { target: { value: 'ru' } });
    expect(onChange).toHaveBeenCalledWith('ru');
  });

  it('the studio settings show the chosen language and set another', () => {
    const onChange = vi.fn();
    sheet({ value: 'ru', onChange });
    const select = screen.getByRole('combobox', {
      name: t('studio.frame.settings.language'),
    }) as HTMLSelectElement;
    expect(select.value).toBe('ru');
    fireEvent.change(select, { target: { value: 'es' } });
    expect(onChange).toHaveBeenCalledWith('es');
  });

  it('neither view shows a select when not given one', () => {
    menu();
    expect(screen.queryByLabelText(t('admin.menu.language'))).toBeNull();
    cleanup();
    sheet();
    expect(screen.queryByLabelText(t('studio.frame.settings.language'))).toBeNull();
  });
});
