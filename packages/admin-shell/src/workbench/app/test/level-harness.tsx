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
  // The top bar's level button is named by what it shows: "Development level", then the level.
  const barName = new RegExp(`^${t('studio.level.choices')}`);
  const openSheet = async () => {
    fireEvent.click(await screen.findByRole('button', { name: barName }));
    return screen.getByRole('dialog');
  };
  const row = (dialog: HTMLElement, kind: string) =>
    dialog.querySelector(`[data-level="${kind}"] strong`)?.textContent;
  const bar = () => document.querySelector('button[aria-haspopup="dialog"]')?.textContent ?? '';
  const door = () =>
    screen.queryAllByRole('img', { name: t('studio.level.autoDoor'), hidden: true });
  const seals = (dialog: HTMLElement) =>
    [...dialog.querySelectorAll('[data-design-seal]')].map((el) => el.textContent);
  return { t, mount, openSheet, row, bar, barName, door, seals };
}
