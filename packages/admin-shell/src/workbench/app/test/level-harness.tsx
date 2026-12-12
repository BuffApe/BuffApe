import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { adminCatalog } from '../../../i18n/index.ts';
import { workbenchCatalog } from '../../catalog.ts';
import { studioCatalog } from '../../studio/i18n/index.ts';
import { StudioApp } from '../StudioApp.tsx';
import type { levelServer } from './level-server.ts';

/** The real studio against a fake server, and ways to read what the level surfaces say. */
export function levelHarness(locale: string) {
  const translator = createI18n({
    locale,
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
  });
  const t = (key: string, values?: Record<string, string>) => translator.t(locale, key, values);
  const mount = (server: ReturnType<typeof levelServer>, every = 60_000) =>
    render(
      <I18nProvider translator={translator}>
        <StudioApp
          token="fixture"
          fetch={server.fetch}
          every={every}
          dark={false}
          onDark={() => {}}
        />
      </I18nProvider>,
    );
  // The top bar's level pill is named "Development level", then the level and any cue it carries.
  const barName = new RegExp(`^${t('studio.level.choices')}`);
  // The pill opens its menu; the menu's More options opens the level's full sheet.
  const openSheet = async () => {
    fireEvent.click(await screen.findByRole('button', { name: barName }));
    fireEvent.click(screen.getByRole('button', { name: t('studio.level.menu.more') }));
    return screen.getByRole('dialog');
  };
  // The selected level is the pressed row ("Reading…" when none is); the levels in effect and saved
  // are in the sheet's Details.
  const row = (dialog: HTMLElement, kind: string) =>
    kind === 'proposed'
      ? (dialog.querySelector('[aria-pressed="true"]')?.getAttribute('aria-label') ??
        t('studio.level.unknown'))
      : dialog.querySelector(`[data-level="${kind}"] strong`)?.textContent;
  // What the pill says: its name for a screen reader and its tooltip carry the level and its cue.
  const bar = () =>
    document.querySelector('button[aria-haspopup="dialog"]')?.getAttribute('aria-label') ?? '';
  const door = () =>
    screen.queryAllByRole('img', { name: t('studio.level.autoDoor'), hidden: true });
  return { t, mount, openSheet, row, bar, barName, door };
}
