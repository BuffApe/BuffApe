// The header's quiet parts: the settings gear and its sheet, the level chip, the branch chip, and the
// small "why" that explains an unavailable control in place. English and Spanish.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { LevelChoiceContext } from '../../app/level-choice.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { SettingsSheet } from './SettingsSheet.tsx';
import { TopBar } from './TopBar.tsx';
import { Unavailable } from './Unavailable.tsx';

const product = { name: 'Notes', branch: 'main', agent: { name: 'Codex', line: '' } };

describe.each(['en', 'es'])('%s: settings, level chip and why', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = (key: string, values?: Record<string, string>) => translator.t(locale, key, values);
  const wrap = (ui: ReactNode) => render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
  const bar = (props: Partial<Parameters<typeof TopBar>[0]> = {}) =>
    wrap(
      <LevelChoiceContext
        value={{ proposed: 'review', committed: 'review', effective: 'review', status: 'saved' }}
      >
        <TopBar product={product} level="review" dark={false} compact={false} {...props} />
      </LevelChoiceContext>,
    );
  const chip = (cue: string) => t('studio.level.chip', { level: cue });

  describe('the sheet', () => {
    const sheet = (props: Partial<Parameters<typeof SettingsSheet>[0]> = {}) =>
      wrap(
        <SettingsSheet
          level="review"
          product={product}
          onClose={() => {}}
          onLevel={() => {}}
          {...props}
        />,
      );

    it('opens the level from its first row and says what always waits for a person', () => {
      const onLevel = vi.fn();
      sheet({ onLevel });
      const dialog = screen.getByRole('dialog', { name: t('studio.frame.settings') });
      expect(within(dialog).getByText(t('studio.frame.settings.person'))).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: t('studio.frame.level.review') }));
      expect(onLevel).toHaveBeenCalledOnce();
    });

    it('goes to this computer pages with onGo, marking the one you are on', () => {
      const onGo = vi.fn();
      sheet({ onGo, page: 'devices' });
      const dialog = screen.getByRole('dialog');
      for (const id of ['agents', 'devices', 'dev'] as const) {
        const row = within(dialog).getByRole('button', { name: t(`studio.frame.page.${id}`) });
        expect(row.getAttribute('aria-current')).toBe(id === 'devices' ? 'page' : null);
        fireEvent.click(row);
        expect(onGo).toHaveBeenLastCalledWith(id);
      }
    });

    it('says the host applies the limits only when the host starts the agents', () => {
      sheet();
      expect(screen.queryByText(t('studio.frame.settings.host'))).toBeNull();
      cleanup();
      sheet({ product: { ...product, hostLaunched: true } });
      const dialog = screen.getByRole('dialog', { name: t('studio.frame.settings') });
      expect(within(dialog).getByText(t('studio.frame.settings.host'))).toBeTruthy();
      expect(within(dialog).getByText(t('studio.frame.settings.person'))).toBeTruthy();
    });

    it('lists only the pages the host built, and names the machine when the host does', () => {
      sheet({ onGo: () => {}, places: ['agents'], product: { ...product, machine: 'Lab box' } });
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('region', { name: 'Lab box' })).toBeTruthy();
      expect(
        within(dialog).getByRole('button', { name: t('studio.frame.page.agents') }),
      ).toBeTruthy();
      expect(
        within(dialog).queryByRole('button', { name: t('studio.frame.page.devices') }),
      ).toBeNull();
    });

    it('leaves the computer section out when no page is built, and disables rows without onGo', () => {
      const { unmount } = sheet({ places: [] });
      expect(screen.queryByRole('region', { name: t('studio.frame.rail.computer') })).toBeNull();
      unmount();
      sheet({});
      const agents = screen.getByRole('button', { name: t('studio.frame.page.agents') });
      expect(agents).toHaveProperty('disabled', true);
    });

    it('shows Help only when the studio has it', () => {
      const onHelp = vi.fn();
      const { unmount } = sheet({});
      expect(screen.queryByRole('button', { name: t('studio.frame.help') })).toBeNull();
      unmount();
      sheet({ onHelp });
      fireEvent.click(screen.getByRole('button', { name: t('studio.frame.help') }));
      expect(onHelp).toHaveBeenCalledOnce();
    });
  });

  describe('the top bar', () => {
    it('names the level chip by the level and opens the level choices from it', () => {
      const onLevel = vi.fn();
      bar({ onLevel });
      const button = screen.getByRole('button', { name: chip(t('studio.frame.level.review')) });
      expect(button.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(button);
      // The pill opens its menu of the four levels; a pick saves from there.
      const dialog = screen.getByRole('dialog', { name: t('studio.level.choices') });
      expect(button.getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(within(dialog).getByRole('button', { name: t('studio.level.level.lead') }));
      expect(onLevel).toHaveBeenCalledWith('lead');
    });

    it('says in one sentence what always waits for a person, as Settings promises', () => {
      bar({ agentName: 'Codex' });
      fireEvent.click(screen.getByRole('button', { name: chip(t('studio.frame.level.review')) }));
      const dialog = screen.getByRole('dialog', { name: t('studio.level.choices') });
      expect(within(dialog).getByText(t('studio.level.menu.always'))).toBeTruthy();
      // The rows name the default agent the frame passes in.
      expect(dialog.textContent).toContain(
        translator.t(locale, 'studio.level.line.review', { agent: 'Codex' }),
      );
    });

    it('keeps the chip name for screen readers when compact, with the words hidden', () => {
      bar({ compact: true });
      const button = screen.getByRole('button', { name: chip(t('studio.frame.level.review')) });
      expect(button.getAttribute('title')).toBe(chip(t('studio.frame.level.review')));
      const words = button.querySelector('[data-chrome-line]') as HTMLElement;
      expect(words.textContent).toBe(t('studio.frame.level.review'));
      // The words are visually hidden, not removed.
      expect(words.style.position).toBe('absolute');
    });

    it('shows the branch only when it is not main, and never when compact', () => {
      const branch = t('studio.frame.branch');
      const { unmount } = bar();
      expect(screen.queryByTitle(branch)).toBeNull();
      unmount();
      const other = { ...product, branch: 'feature/x' };
      const second = bar({ product: other });
      expect(screen.getByTitle(branch).textContent).toBe('feature/x');
      second.unmount();
      bar({ product: other, compact: true });
      expect(screen.queryByTitle(branch)).toBeNull();
    });

    it('opens Settings from the gear, then the level from its row, closing the sheet first', () => {
      bar({ onHelp: () => {}, onGo: () => {} });
      fireEvent.click(screen.getByRole('button', { name: t('studio.frame.settings') }));
      const settings = screen.getByRole('dialog', { name: t('studio.frame.settings') });
      fireEvent.click(
        within(settings).getByRole('button', { name: t('studio.frame.level.review') }),
      );
      expect(screen.queryByRole('dialog', { name: t('studio.frame.settings') })).toBeNull();
      expect(screen.getByRole('dialog', { name: t('studio.level.title') })).toBeTruthy();
    });

    it('closes Settings before it goes to a page or to Help', () => {
      const onGo = vi.fn();
      const onHelp = vi.fn();
      bar({ onGo, onHelp });
      fireEvent.click(screen.getByRole('button', { name: t('studio.frame.settings') }));
      fireEvent.click(screen.getByRole('button', { name: t('studio.frame.page.dev') }));
      expect(onGo).toHaveBeenCalledWith('dev');
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: t('studio.frame.settings') }));
      fireEvent.click(screen.getByRole('button', { name: t('studio.frame.help') }));
      expect(onHelp).toHaveBeenCalledOnce();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('starts with Settings open when asked to', () => {
      bar({ settingsOpen: true });
      expect(screen.getByRole('dialog', { name: t('studio.frame.settings') })).toBeTruthy();
    });

    it('hides the gear and the level chip for a reviewer, who only sees who they are', () => {
      bar({ reviewer: 'Sam' });
      expect(screen.queryByRole('button', { name: t('studio.frame.settings') })).toBeNull();
      expect(
        screen.queryByRole('button', { name: new RegExp(`^${t('studio.level.choices')}`) }),
      ).toBeNull();
      expect(screen.getByText(t('studio.drawn.reviewer', { name: 'Sam' }))).toBeTruthy();
    });

    it('shows the project as a button only when the host can switch it', () => {
      const onProject = vi.fn();
      bar({ onProject });
      fireEvent.click(
        screen.getByRole('button', { name: t('studio.frame.project', { name: 'Notes' }) }),
      );
      expect(onProject).toHaveBeenCalledOnce();
    });
  });

  describe('the why beside an unavailable control', () => {
    const control = (describedBy: string) => (
      <button type="button" disabled aria-describedby={describedBy}>
        Live
      </button>
    );
    const why = t('studio.unavailable.why', { control: 'Live' });

    it('reveals and hides the cause and reason in place, naming the control it explains', () => {
      wrap(
        <Unavailable control="Live" cause="notBuilt" reason="Not made yet.">
          {control}
        </Unavailable>,
      );
      const button = screen.getByRole('button', { name: why });
      const live = screen.getByRole('button', { name: 'Live' });
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(document.getElementById(button.getAttribute('aria-controls') ?? '')).toBeNull();
      // Even closed, the reason describes the control for screen readers, and is not on screen.
      const hidden = document.getElementById(live.getAttribute('aria-describedby') ?? '');
      expect(hidden?.hidden).toBe(true);
      expect(hidden?.textContent).toContain('Not made yet.');
      fireEvent.click(button);
      expect(button.getAttribute('aria-expanded')).toBe('true');
      const shown = document.getElementById(button.getAttribute('aria-controls') ?? '');
      expect(shown?.hidden).toBe(false);
      expect(shown?.textContent).toContain(t('studio.unavailable.cause.notBuilt'));
      expect(shown?.textContent).toContain('Not made yet.');
      fireEvent.click(button);
      expect(document.getElementById(button.getAttribute('aria-controls') ?? '')).toBeNull();
      expect(live).toHaveProperty('disabled', true);
    });

    it('keeps only the described control when compact', () => {
      wrap(
        <Unavailable control="Live" cause="rights" reason="Needs the release right." compact>
          {control}
        </Unavailable>,
      );
      expect(screen.queryByRole('button', { name: why })).toBeNull();
      const live = screen.getByRole('button', { name: 'Live' });
      expect(
        document.getElementById(live.getAttribute('aria-describedby') ?? '')?.textContent,
      ).toContain('Needs the release right.');
    });
  });
});
