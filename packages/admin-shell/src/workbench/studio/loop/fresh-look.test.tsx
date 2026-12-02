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
import { StepNotes } from './SaveStep.tsx';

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

describe('A fresh look before you save', () => {
  it.each(['en', 'es'])('%s: Save stays enabled while the review still runs', (locale) => {
    const t = words(locale);
    const onSave = vi.fn();
    render(
      <LoopLocale locale={locale}>
        <StepNotes
          agent="Claude Code"
          draft={{
            save: { state: 'unsaved', files: ['plan/journeys.md'], branch: 'main' },
            onSave,
            fresh: { review: review('running'), agent: 'Claude Code' },
          }}
        />
      </LoopLocale>,
    );
    expect(screen.getByText(t('studio.fresh.title'))).toBeTruthy();
    expect(screen.getByText(t('studio.fresh.running'))).toBeTruthy();
    const save = screen.getByRole('button', { name: t('studio.loop.planning.save.button') });
    expect(save).toHaveProperty('disabled', false);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('shows nothing for a review that failed', () => {
    const t = words('en');
    render(
      <LoopLocale>
        <StepNotes
          agent="Claude Code"
          draft={{ fresh: { review: review('failed'), agent: 'Claude Code' } }}
        />
      </LoopLocale>,
    );
    expect(screen.queryByText(t('studio.fresh.title'))).toBeNull();
  });

  it('Take sends the finding to the step’s chat, then shows it taken; Leave hides one', async () => {
    const t = words('en');
    const state = loopFacts();
    let current = review('done', ['Add the failure path.', 'Name who pays.']);
    const answer = vi.fn(async (_step: string, id: string, choice: 'take' | 'leave') => {
      current = {
        ...current,
        findings: current.findings.map((f) =>
          f.id === id ? { ...f, answer: choice === 'take' ? 'taken' : 'left' } : f,
        ),
      };
      return true;
    });
    const actions = studioActions(vi.fn(async () => undefined));
    actions.fresh = {
      read: vi.fn(async () => ({ review: current })),
      answer,
      setting: vi.fn(),
    };
    const onStep = vi.fn(async () => true);
    render(
      <LoopLocale>
        <StudioPages state={state} page="journeys" actions={actions} onStep={onStep} />
      </LoopLocale>,
    );
    expect(await screen.findByText('Add the failure path.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: t('studio.fresh.take') })[0] as Element);
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'journeys', work: 'planning' },
        t('studio.fresh.message', { finding: 'Add the failure path.' }),
      ),
    );
    expect(await screen.findByText(t('studio.fresh.taken'))).toBeTruthy();
    expect(answer).toHaveBeenCalledWith('journeys', 'finding-0', 'take');
    fireEvent.click(screen.getByRole('button', { name: t('studio.fresh.leave') }));
    await waitFor(() => expect(screen.queryByText('Name who pays.')).toBeNull());
    expect(answer).toHaveBeenCalledWith('journeys', 'finding-1', 'leave');
  });

  it('keeps a finding when the chat is busy and says so', async () => {
    const t = words('en');
    const actions = studioActions(vi.fn(async () => undefined));
    const answer = vi.fn(async () => true);
    actions.fresh = {
      read: vi.fn(async () => ({ review: review('done', ['Add the failure path.']) })),
      answer,
      setting: vi.fn(),
    };
    render(
      <LoopLocale>
        <StudioPages
          state={loopFacts()}
          page="journeys"
          actions={actions}
          onStep={vi.fn(async () => false)}
        />
      </LoopLocale>,
    );
    fireEvent.click(await screen.findByRole('button', { name: t('studio.fresh.take') }));
    expect(await screen.findByText(t('studio.fresh.busy'))).toBeTruthy();
    expect(answer).not.toHaveBeenCalled();
  });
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
