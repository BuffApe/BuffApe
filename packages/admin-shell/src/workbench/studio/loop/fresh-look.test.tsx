import type { FreshCritique, FreshReview } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { AgentsPage } from './AgentsPage.tsx';
import { CritiqueNote } from './CritiqueNote.tsx';

const at = '2026-12-01T12:00:00.000Z';
const words = (locale: string) =>
  createI18n({ catalogs: [adminCatalog, studioCatalog], locale }).forLocale(locale);
const review = (state: FreshReview['state'], texts: string[] = []): FreshReview => ({
  state,
  agent: 'claude',
  at,
  ...(state === 'running' ? {} : { seconds: 12 }),
  findings: texts.map((text, i) => ({ id: `finding-${i}`, text })),
});

function freshFake(current: () => FreshReview) {
  const answers = vi.fn(
    async (
      _step: string,
      _ids: readonly string[],
      _answer: 'take' | 'leave',
    ): Promise<true | string> => true,
  );
  const again = vi.fn(async (): Promise<true | string> => true);
  const actions = studioActions(vi.fn(async () => undefined));
  actions.fresh = {
    read: vi.fn(async () => ({ review: current() })),
    answers,
    again,
    setting: vi.fn(),
  };
  return { actions, answers, again };
}

describe('the second look, in the step’s card', () => {
  it('Fix sends the ticked findings as one message whose turn starts no new look, then answers them', async () => {
    const t = words('en');
    const fake = freshFake(() =>
      review('done', ['Add the failure path.', 'Name who pays.', 'Drop the extra role.']),
    );
    const onStep = vi.fn(async () => true);
    render(
      <LoopLocale>
        <StudioPages state={loopFacts()} page="journeys" actions={fake.actions} onStep={onStep} />
      </LoopLocale>,
    );
    expect(await screen.findByText(t('studio.one.look.title', { count: 3 }))).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Name who pays.' }));
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.look.fix', { count: 2 }) }));
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'journeys', work: 'planning' },
        `${t('studio.one.look.message', { count: 2 })}
- Add the failure path.
- Drop the extra role.`,
        true,
        true,
      ),
    );
    expect(onStep).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(fake.answers).toHaveBeenCalledWith('journeys', ['finding-0', 'finding-2'], 'take'),
    );
    expect(fake.answers).toHaveBeenCalledWith('journeys', ['finding-1'], 'leave');
    // The card keeps the list it works on while the agent fixes.
    expect(
      await screen.findByText(t('studio.one.work.fixing', { agent: 'Claude Code', count: 2 })),
    ).toBeTruthy();
    expect(screen.queryByText(t('studio.one.look.title', { count: 3 }))).toBeNull();
  });

  it('Not now leaves them all and folds to one line, with Look again', async () => {
    const t = words('en');
    const fake = freshFake(() => review('done', ['Add the failure path.', 'Name who pays.']));
    render(
      <LoopLocale>
        <StudioPages state={loopFacts()} page="journeys" actions={fake.actions} onStep={vi.fn()} />
      </LoopLocale>,
    );
    fireEvent.click(await screen.findByRole('button', { name: t('studio.one.look.later') }));
    expect(await screen.findByText(t('studio.one.done.skipped', { count: 2 }))).toBeTruthy();
    expect(fake.answers).toHaveBeenCalledWith('journeys', ['finding-0', 'finding-1'], 'leave');
    expect(screen.queryByText('Name who pays.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('studio.one.look.again') }));
    await waitFor(() => expect(fake.again).toHaveBeenCalledWith('journeys'));
  });

  it.each(['en', 'es'])(
    '%s: a running look is a quiet line, never a card; a failed one shows nothing',
    async (locale) => {
      const t = words(locale);
      let current = review('running');
      const fake = freshFake(() => current);
      const { rerender } = render(
        <LoopLocale locale={locale}>
          <StudioPages
            state={loopFacts()}
            page="journeys"
            actions={fake.actions}
            onStep={vi.fn()}
          />
        </LoopLocale>,
      );
      expect(await screen.findByText(t('studio.one.look.running'))).toBeTruthy();
      // The step itself stays the one thing to do.
      expect(screen.getByText(t('studio.one.read.journeys'))).toBeTruthy();
      current = review('failed', ['Never shown.']);
      rerender(
        <LoopLocale locale={locale}>
          <StudioPages
            state={{ ...loopFacts() }}
            page="journeys"
            actions={fake.actions}
            onStep={vi.fn()}
          />
        </LoopLocale>,
      );
      await waitFor(() => expect(screen.queryByText(t('studio.one.look.running'))).toBeNull(), {
        timeout: 8000,
      });
      expect(screen.queryByText('Never shown.')).toBeNull();
    },
  );
});

describe('the setting and the critique', () => {
  it('turns the fresh look off from Settings › Agents', () => {
    const t = words('en');
    const onChange = vi.fn();
    render(
      <I18nProvider translator={createI18n({ catalogs: [adminCatalog, studioCatalog] })}>
        <AgentsPage sample={studioSample} review={{ on: true, onChange }} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('switch', { name: t('studio.fresh.setting.label') }));
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it.each(['en', 'es'])('%s: says the critique runs, then names its file', (locale) => {
    const t = words(locale);
    const critique: FreshCritique = { state: 'running', agent: 'claude', at, change: 'C-001' };
    const { rerender } = render(
      <LoopLocale locale={locale}>
        <CritiqueNote critique={critique} />
      </LoopLocale>,
    );
    expect(screen.getByText(t('studio.fresh.critique.running'))).toBeTruthy();
    rerender(
      <LoopLocale locale={locale}>
        <CritiqueNote
          critique={{ ...critique, state: 'done', seconds: 40, file: 'design/critique.md' }}
        />
      </LoopLocale>,
    );
    expect(screen.getByText('design/critique.md')).toBeTruthy();
  });
});
