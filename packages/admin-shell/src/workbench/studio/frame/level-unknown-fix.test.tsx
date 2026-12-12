import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { type LevelChoice, LevelChoiceContext } from '../../app/level-choice.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { BrandPage } from '../loop/BrandPage.tsx';
import { LevelChoices } from './LevelChoices.tsx';
import { LoopSteps } from './LoopSteps.tsx';
import { TopBar } from './TopBar.tsx';

describe.each(['en', 'es'])('%s: FU36 round 3, an unknown level is never an approval', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = (key: string, values?: Record<string, string>) => translator.t(locale, key, values);
  const unknown: LevelChoice = { proposed: 'auto', status: 'unknown' };
  const product = { name: 'Fixture', branch: 'main', agent: { name: 'Codex', line: '' } };
  const wrap = (choice: LevelChoice | null, children: React.ReactNode) => (
    <I18nProvider translator={translator}>
      <LevelChoiceContext value={choice}>{children}</LevelChoiceContext>
    </I18nProvider>
  );

  it('MUST1: the Brand page, the sheet and the rail never say "You approve" when the level is unknown', () => {
    render(
      wrap(
        unknown,
        <>
          <LevelChoices store={unknown} />
          <BrandPage sample={studioSample} level={null} picked="warm" />
          <LoopSteps stage="brief" level="auto" page="brief" collapsed={false} onGo={() => {}} />
        </>,
      ),
    );
    // The Brand page's seal: the sheet no longer says who approves Brand and Prototype.
    expect(screen.getAllByText(t('studio.level.sealUnknown'))).toHaveLength(1);
    expect(screen.queryByText(t('studio.level.youSeal'))).toBeNull();
    expect(screen.queryByText(t('studio.level.agentSeal'))).toBeNull();
    for (const page of ['brand', 'prototype']) {
      const row = screen.getByRole('button', {
        name: new RegExp(`^${t(`studio.frame.page.${page}`)}`),
      });
      expect(within(row).getByRole('img', { name: t('studio.frame.seal.unknown') })).toBeTruthy();
      expect(within(row).queryByRole('img', { name: t('studio.frame.seal.todo') })).toBeNull();
    }
    // Release is always a person, at every level.
    const release = screen.getByRole('button', {
      name: new RegExp(`^${t('studio.frame.page.release')}`),
    });
    expect(within(release).getByRole('img', { name: t('studio.frame.seal.todo') })).toBeTruthy();
  });

  it('MUST3: the top bar shows the effective level, else the selection marked not confirmed or saving', () => {
    const bar = (choice: LevelChoice | null) =>
      render(wrap(choice, <TopBar product={product} level="guide" dark={false} compact={false} />));
    const name = (level: string) => t(`studio.frame.level.${level}`);
    // The pill shows the level; its name and tooltip carry the cue.
    const label = () =>
      screen
        .getByRole('button', { name: new RegExp(`^${t('studio.level.choices')}`) })
        .getAttribute('aria-label');
    // A refused downgrade written to the file: the requested lower level is in effect.
    let view = bar({ proposed: 'guide', committed: 'auto', effective: 'guide', status: 'refused' });
    expect(label()).toContain(name('guide'));
    expect(label()).not.toContain(name('auto'));
    view.unmount();
    // A refused upgrade is never in effect, and neither is the saved level (its draft may commit).
    view = bar({ proposed: 'auto', committed: 'guide', status: 'refused' });
    expect(label()).toContain(t('studio.level.bar.unconfirmed', { level: name('auto') }));
    view.unmount();
    view = bar(unknown);
    expect(label()).toContain(t('studio.level.bar.unconfirmed', { level: name('auto') }));
    view.unmount();
    view = bar({ proposed: 'auto', status: 'pending' });
    expect(label()).toContain(t('studio.level.bar.saving', { level: name('auto') }));
    view.unmount();
    // No served facts at all: the prop is only a selection, never confirmed.
    bar(null);
    expect(label()).toContain(t('studio.level.bar.unconfirmed', { level: name('guide') }));
  });

  // FU36 fix 11: a screen reader hears the level, that the level in effect couldn't be read, and the
  // last save's cue, in the wide and the compact bar alike (the pill itself shows the level alone).
  it.each([false, true])(
    'A11Y: the level button is named by its level and cue (compact: %s)',
    (compact) => {
      const name = (level: string) => t(`studio.frame.level.${level}`);
      const states: [LevelChoice, string][] = [
        [
          { proposed: 'guide', committed: 'guide', effective: 'guide', status: 'saved' },
          name('guide'),
        ],
        [
          { proposed: 'auto', status: 'pending' },
          t('studio.level.bar.saving', { level: name('auto') }),
        ],
        [
          { proposed: 'auto', committed: 'guide', effective: 'guide', status: 'refused' },
          t('studio.level.bar.refused', { level: name('guide') }),
        ],
        [
          { proposed: 'auto', committed: 'auto', effective: 'auto', status: 'partial' },
          t('studio.level.bar.partial', { level: name('auto') }),
        ],
        [unknown, t('studio.level.bar.unconfirmed', { level: name('auto') })],
        [{ status: 'unknown' }, t('studio.level.unknown')],
      ];
      for (const [choice, cue] of states) {
        const view = render(
          wrap(choice, <TopBar product={product} level="guide" dark={false} compact={compact} />),
        );
        expect(
          screen.getByRole('button', { name: t('studio.level.chip', { level: cue }) }),
        ).toBeTruthy();
        view.unmount();
      }
    },
  );
});
