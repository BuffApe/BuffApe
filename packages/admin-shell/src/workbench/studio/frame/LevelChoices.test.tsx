import { AUTONOMY, limitedLevel } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { type LevelChoice, LevelChoiceContext } from '../../app/level-choice.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { BrandPage } from '../loop/BrandPage.tsx';
import { PrototypePage } from '../loop/PrototypePage.tsx';
import { LEVELS } from '../types.ts';
import { LevelChoices } from './LevelChoices.tsx';
import { LoopSteps } from './LoopSteps.tsx';

describe.each(['en', 'es'])('%s: served development choices', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = (key: string) => translator.t(locale, key);
  const mount = (choice: LevelChoice, named = false) =>
    render(
      <I18nProvider translator={translator}>
        <LevelChoiceContext value={choice}>
          <LevelChoices store={choice} />
          <BrandPage
            sample={studioSample}
            level={choice.effective ?? null}
            picked="warm"
            signatures={named ? { required: 1, waiting: ['Founder'], signed: [] } : undefined}
          />
          <PrototypePage sample={studioSample} moment="proto-v1" level={choice.effective ?? null} />
          <LoopSteps stage="brand" level="auto" page="brand" collapsed={false} onGo={() => {}} />
        </LevelChoiceContext>
      </I18nProvider>,
    );

  it('gives every choice one line, opens only the selected one, and says what a person always approves', () => {
    for (const level of LEVELS) {
      const { unmount } = mount({
        proposed: level,
        committed: level,
        effective: level,
        status: 'saved',
      });
      const choices = screen.getByRole('group', { name: t('studio.level.choices') });
      // As drawn: the most the agent does first.
      expect(
        within(choices)
          .getAllByRole('button')
          .map((b) => b.getAttribute('aria-label')),
      ).toEqual(
        ['auto', 'review', 'guide', 'lead'].map((option) => t(`studio.level.level.${option}`)),
      );
      for (const option of LEVELS) {
        const button = within(choices).getByRole('button', {
          name: t(`studio.level.level.${option}`),
        });
        expect(button.textContent).toContain(
          translator.t(locale, `studio.level.line.${option}`, {
            agent: t('studio.level.yourAgent'),
          }),
        );
        expect(button.textContent?.includes(t(`studio.level.more.${option}.1`))).toBe(
          option === level,
        );
        expect(button.getAttribute('aria-pressed')).toBe(String(option === level));
      }
      expect(screen.getByText(t('studio.level.always'))).toBeTruthy();
      // Who approves Brand and Prototype is said on those pages only. These drawn pages have no
      // right missing, so they say "you"; the served pages say "Person only" when the viewer
      // lacks approve:brand or approve:prototype.
      expect(screen.getAllByText(t(`studio.level.design.${level}`))).toHaveLength(2);
      expect(
        screen.getAllByText(
          t(level === 'auto' ? 'studio.level.agentSeal' : 'studio.level.youSeal'),
        ),
      ).toHaveLength(2);
      expect(screen.queryAllByRole('img', { name: t('studio.level.autoDoor') })).toHaveLength(
        level === 'auto' ? 2 : 0,
      );
      // Release still has the person's seal even on Autopilot.
      expect(
        within(
          screen.getByRole('button', { name: new RegExp(`^${t('studio.frame.page.release')}`) }),
        ).getByRole('img', { name: t('studio.frame.seal.todo') }),
      ).toBeTruthy();
      unmount();
    }
  });

  it('uses effective permissions through pending/refused upgrades and immediate downgrades', () => {
    for (const status of ['pending', 'refused'] as const)
      for (const upgrade of [true, false]) {
        const { unmount } = mount({
          proposed: upgrade ? 'auto' : 'guide',
          committed: upgrade ? 'guide' : 'auto',
          effective: 'guide',
          status,
        });
        expect(screen.getAllByText(t('studio.level.design.guide'))).toHaveLength(2);
        expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
        expect(
          screen.getByText(t(upgrade ? 'studio.level.upgrade' : 'studio.level.downgrade')),
        ).toBeTruthy();
        const line = screen.getByRole(status === 'refused' ? 'alert' : 'status');
        expect(within(line).queryByText(t('studio.level.status.saved'))).toBeNull();
        expect(within(line).getByText(t(`studio.level.status.${status}`))).toBeTruthy();
        // A refusal says which level is still in effect; a save in flight says when it lands.
        if (status === 'refused')
          expect(line.textContent).toContain(
            translator.t(locale, 'studio.level.still', { level: t('studio.level.level.guide') }),
          );
        else
          expect(line.textContent).toContain(
            t(upgrade ? 'studio.level.upgrade' : 'studio.level.downgrade'),
          );
        unmount();
      }
  });

  it('picks the timing line by autonomy against the saved level, not by what is in effect', () => {
    // A downgrade is a downgrade even before In effect has caught up with it.
    const { unmount } = mount({
      proposed: 'guide',
      committed: 'auto',
      effective: 'auto',
      status: 'refused',
    });
    expect(screen.getByText(t('studio.level.downgrade'))).toBeTruthy();
    expect(screen.queryByText(t('studio.level.upgrade'))).toBeNull();
    unmount();
    mount({ proposed: 'lead', committed: 'review', effective: 'review', status: 'unsaved' });
    expect(screen.getByText(t('studio.level.downgrade'))).toBeTruthy();
  });

  it('picks the timing line for every pair by the server autonomy order, mid-save and refused', () => {
    // The display order (auto, You drive, Review, You lead) is not the autonomy order: You drive
    // to Review is an upgrade, Review to You drive a downgrade.
    for (const committed of LEVELS)
      for (const proposed of LEVELS)
        for (const status of ['pending', 'refused'] as const) {
          const effective = limitedLevel(committed, proposed);
          const { unmount } = mount({ proposed, committed, effective, status });
          const upgrade = AUTONOMY.indexOf(proposed) > AUTONOMY.indexOf(committed);
          const label = `${committed} -> ${proposed} (${status})`;
          if (proposed === committed) {
            expect(screen.queryByText(t('studio.level.upgrade')), label).toBeNull();
            expect(screen.queryByText(t('studio.level.downgrade')), label).toBeNull();
          } else {
            expect(screen.queryByText(t('studio.level.upgrade')) !== null, label).toBe(upgrade);
            expect(screen.queryByText(t('studio.level.downgrade')) !== null, label).toBe(!upgrade);
          }
          unmount();
        }
  });

  it('lands a choice at or below the saved level at once, whatever a pending draft limits In effect to', () => {
    // Saved Autopilot, a refused draft limits it to You drive: Review is more than In effect but
    // less than the saved level, so the server puts it in effect at once.
    const { unmount } = mount({
      proposed: 'review',
      committed: 'auto',
      effective: 'guide',
      status: 'pending',
    });
    expect(screen.getByText(t('studio.level.downgrade'))).toBeTruthy();
    expect(screen.queryByText(t('studio.level.upgrade'))).toBeNull();
    expect(screen.queryByText(t('studio.level.upgradeStays'))).toBeNull();
    unmount();
    // A refused downgrade whose file was restored: In effect is still Autopilot.
    mount({ proposed: 'guide', committed: 'auto', effective: 'auto', status: 'refused' });
    expect(screen.getByText(t('studio.level.downgrade'))).toBeTruthy();
  });

  it('says the saved level stays in effect only while it is', () => {
    // Saved Review, a draft limits it to Lead, Autopilot waits for a commit.
    const { unmount } = mount({
      proposed: 'auto',
      committed: 'review',
      effective: 'lead',
      status: 'refused',
    });
    expect(screen.getByText(t('studio.level.upgrade'))).toBeTruthy();
    expect(screen.queryByText(t('studio.level.upgradeStays'))).toBeNull();
    unmount();
    mount({ proposed: 'auto', committed: 'review', effective: 'review', status: 'unsaved' });
    expect(screen.getByText(t('studio.level.upgrade'))).toBeTruthy();
    expect(screen.getByText(t('studio.level.upgradeStays'))).toBeTruthy();
  });

  it('shows the answer words under the status, nowhere else', () => {
    const { unmount } = mount({
      proposed: 'auto',
      committed: 'guide',
      effective: 'guide',
      status: 'refused',
      detail: 'Git said no.\nprobe-hook-refuses',
    });
    expect(screen.getByText(/probe-hook-refuses/).hasAttribute('data-reason')).toBe(true);
    unmount();
    const { container } = mount({
      proposed: 'auto',
      committed: 'guide',
      effective: 'guide',
      status: 'refused',
    });
    expect(container.querySelector('[data-reason]')).toBeNull();
  });

  it('shows no selection when nothing says which level is selected', () => {
    mount({ status: 'unknown' });
    for (const button of within(
      screen.getByRole('group', { name: t('studio.level.choices') }),
    ).getAllByRole('button'))
      expect(button.getAttribute('aria-pressed')).toBe('false');
    // Details: neither the level in effect nor the saved one is known.
    expect(screen.getAllByText(t('studio.level.unknown'))).toHaveLength(2);
    expect(screen.getByRole('status').textContent).toBe(t('studio.level.status.unknown'));
    expect(screen.queryByText(t('studio.level.downgrade'))).toBeNull();
  });

  it('never substitutes an Autopilot seal for a named person or an unknown effective level', () => {
    const { unmount } = mount(
      { proposed: 'auto', effective: 'auto', committed: 'auto', status: 'saved' },
      true,
    );
    // The Brand page's named people; the Prototype page here has no named rule.
    expect(screen.getAllByText(t('studio.level.people'))).toHaveLength(1);
    unmount();
    mount({ proposed: 'auto', status: 'unknown' });
    expect(screen.getAllByText(t('studio.level.design.unknown'))).toHaveLength(2);
    expect(screen.getAllByText(t('studio.level.unknown'))).toHaveLength(2);
    expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
  });
});
