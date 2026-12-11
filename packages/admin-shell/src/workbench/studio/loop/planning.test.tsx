import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { StudioPlaces } from '../../app/places.ts';
import { StudioRail } from '../frame/StudioRail.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { BriefPage } from './BriefPage.tsx';
import { JourneysPage } from './JourneysPage.tsx';
import { PlanPage } from './PlanPage.tsx';
import { RecordFeedback } from './RecordFeedback.tsx';
import { SaveStep, type StepDraft } from './SaveStep.tsx';

const sample = studioSample;
function wrap(ui: ReactElement, locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  return <I18nProvider translator={translator}>{ui}</I18nProvider>;
}
const unsaved = { state: 'unsaved' as const, branch: 'main', files: ['plan/brief.md'] };
const draft: StepDraft = { save: unsaved, onSave: vi.fn() };
function reasons(root: HTMLElement) {
  for (const button of root.querySelectorAll('button:disabled')) {
    const id = button.getAttribute('aria-describedby');
    expect(id, button.textContent ?? '').toBeTruthy();
    expect(document.getElementById(id ?? '')?.textContent).toBeTruthy();
  }
}
it.each(['en', 'es'])(
  'renders every path in a collapsed list and the saved commit in %s',
  (locale) => {
    const files = Array.from({ length: 13 }, (_, i) => `plan/file-${i}.md`);
    const save = vi.fn();
    const view = (state: 'unsaved' | 'saved' | 'writing') =>
      wrap(
        <SaveStep
          save={{ state, files, branch: 'main', commit: 'abc1234' }}
          agent="Codex"
          onSave={save}
        />,
        locale,
      );
    const r = render(view('unsaved'));
    expect(r.container.querySelectorAll('li')).toHaveLength(13);
    expect(r.container.querySelector('details')?.open).toBe(false);
    expect(r.container.textContent).toContain(
      locale === 'en' ? '13 proposed files' : '13 archivos propuestos',
    );
    expect(screen.getByText('plan/file-12.md')).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(save).toHaveBeenCalledOnce();
    r.rerender(view('writing'));
    expect(screen.getByRole('button')).toHaveProperty('disabled', true);
    reasons(r.container);
    r.rerender(view('saved'));
    expect(screen.getByRole('status').textContent).toContain('abc1234');
    expect(screen.queryByRole('button')).toBeNull();
  },
);
it.each(['en', 'es'])(
  'calls committed Record files saved and lists every file a save left out in %s',
  (locale) => {
    const other = Array.from({ length: 12 }, (_, i) => `notes/file-${i}.md`);
    render(
      wrap(
        <RecordFeedback result={{ commit: 'abc1234', files: ['prototype/a.ts'], other }} />,
        locale,
      ),
    );
    expect(screen.getByText(locale === 'en' ? '1 saved file' : '1 archivo guardado')).toBeTruthy();
    expect(screen.queryByText(/proposed|propuesto/)).toBeNull();
    expect(
      screen.getByText(
        locale === 'en'
          ? "12 other changed files weren't saved"
          : 'No se guardaron otros 12 archivos modificados',
      ),
    ).toBeTruthy();
    for (const file of other) expect(screen.getByText(file)).toBeTruthy();
  },
);
it.each(['en', 'es'])(
  'renders every disabled planning action with its own reason in %s',
  (locale) => {
    const r = render(
      wrap(
        <>
          <BriefPage sample={sample} level="guide" draft={draft} />
          <PlanPage sample={sample} draft={draft} />
          <JourneysPage sample={sample} draft={draft} />
        </>,
        locale,
      ),
    );
    reasons(r.container);
  },
);
it.each([BriefPage, PlanPage])(
  'holds Next until a save even if a callback is supplied: %s',
  (View) => {
    const next = vi.fn();
    const r = render(wrap(<View sample={sample} level="guide" draft={draft} onNext={next} />));
    const button = screen.getByRole('button', { name: /Looks right/ });
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText('Save this step first')).toBeTruthy();
    fireEvent.click(button);
    expect(next).not.toHaveBeenCalled();
    r.rerender(
      wrap(
        <View
          sample={sample}
          level="guide"
          draft={{ save: { ...unsaved, state: 'saved', commit: 'abc1234' } }}
          onNext={next}
        />,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Looks right/ }));
    expect(next).toHaveBeenCalledOnce();
  },
);
it('marks the running Plan chat, never an unfinished Brief or global busy', () => {
  const state = facts();
  state.plan.brief = null;
  state.chats = [{ id: 'plan-chat', title: 'plan', agent: 'claude', state: 'running' }];
  const r = render(
    wrap(
      <StudioPlaces state={state} page="brief">
        <StudioRail
          rail={{ form: 'loop', stage: 'brief' }}
          page="brief"
          collapsed={false}
          onGo={vi.fn()}
          product={{ ...sample.product, agent: { ...sample.product.agent, busy: true } }}
        />
        <PlanPage
          sample={{ ...sample, milestones: [], extensions: [] }}
          draft={{ ...draft, writing: true, save: { ...unsaved, state: 'writing' } }}
        />
      </StudioPlaces>,
    ),
  );
  expect(screen.getByRole('button', { name: 'Plan' }).textContent).toContain('Being written now');
  expect(screen.getByRole('button', { name: 'Brief — Next' }).textContent).not.toContain(
    'Being written now',
  );
  expect(screen.getByText(/is writing this page/)).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
  expect(r.container.textContent).not.toContain('0 milestones');
});
it('keeps option questions in the choice card and gives only open text questions Answer in chat', () => {
  const answer = vi.fn();
  const brief = {
    ...sample.brief,
    questions: [
      { question: 'Who can read notes?' },
      { question: 'Length?', choice: 'length' as const },
    ],
  };
  const r = render(
    wrap(
      <BriefPage
        sample={{ ...sample, brief }}
        level="guide"
        onAnswer={answer}
        onAction={vi.fn()}
      />,
    ),
  );
  expect(screen.getAllByRole('button', { name: 'Answer in chat' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Answer in chat' }));
  expect(answer).toHaveBeenCalledExactlyOnceWith('Who can read notes?');
  expect(screen.getAllByRole('button', { name: 'Choose for me' })).toHaveLength(1);
  r.rerender(
    wrap(
      <BriefPage
        sample={{
          ...sample,
          brief: { ...brief, questions: [{ question: 'Who can read notes?' }] },
        }}
        level="guide"
        onAnswer={answer}
      />,
    ),
  );
  expect(r.container.textContent).not.toContain('Choose for me');
});
it('empty Journeys sends exactly its start label', () => {
  const start = vi.fn();
  render(wrap(<JourneysPage sample={{ ...sample, journeys: [] }} onStart={start} />));
  fireEvent.click(screen.getByRole('button', { name: 'Write the journeys' }));
  expect(start).toHaveBeenCalledExactlyOnceWith('Write the journeys');
});
function facts(): StudioState & { plan: NonNullable<StudioState['plan']> } {
  return {
    product: { name: 'Notes', branch: 'main' },
    agents: { file: null, found: [] },
    stack: { state: 'stopped', app: '', api: '', admin: '' },
    runs: {},
    seeds: [],
    plan: {
      brief: { sections: { 'The idea': 'Keep notes', 'Open questions': 'Who can read notes?' } },
      milestones: [{ name: 'First', changes: ['C-002'] }],
      journeys: [],
      brand: null,
      changes: [
        {
          id: 'C-002',
          title: 'Read notes',
          type: 'feature',
          milestone: 'First',
          dependsOn: [],
          touches: [],
          branch: 'change/C-002-read',
          state: 'planned',
          file: 'plan/changes/C-002-read.md',
          steps: ['Open the list'],
          done: ['See the saved note'],
        },
      ],
      unsaved: ['plan/brief.md'],
    },
  };
}
function served(
  page: 'brief' | 'plan' | 'journeys',
  state = facts(),
  post = vi.fn<Parameters<typeof studioActions>[0]>(async () => ({
    ok: true,
    commit: 'abc1234',
    files: ['plan/brief.md'],
  })),
) {
  const onStep = vi.fn();
  const view = (facts: StudioState) =>
    wrap(<StudioPages state={facts} page={page} actions={studioActions(post)} onStep={onStep} />);
  return { ...render(view(state)), state, post, onStep, view };
}
it.each(['brief', 'plan', 'journeys'] as const)(
  'saves the served %s through the existing action and shows its commit',
  async (page) => {
    const file = `plan/${page === 'plan' ? 'roadmap' : page}.md`;
    const state = facts();
    state.plan.unsaved = [file];
    const post = vi.fn(async () => ({ ok: true, commit: 'abc1234', files: [file] }));
    const r = served(page, state, post);
    // The step's own unsaved files list themselves; this server answers the list with a commit.
    await screen.findByText('abc1234');
    expect(r.post).toHaveBeenCalledExactlyOnceWith('/api/save', { step: page });
    if (page !== 'journeys') {
      fireEvent.click(screen.getByRole('button', { name: /Looks right/ }));
      expect(r.onStep).toHaveBeenCalledOnce();
      r.rerender(r.view({ ...r.state, plan: { ...r.state.plan, unsaved: [file] } }));
      expect(screen.getByRole('button', { name: /Looks right/ })).toHaveProperty('disabled', true);
    }
  },
);
it.each(['missing field', 'failed read'] as const)(
  'unknown files after a %s keep Save usable and require session success',
  async (reason) => {
    const state = facts();
    const post = vi
      .fn<Parameters<typeof studioActions>[0]>()
      .mockResolvedValueOnce({ ok: false, detail: 'Git did not save this step.' })
      .mockResolvedValueOnce({ ok: true, commit: 'abc1234', files: ['plan/brief.md'] });
    if (reason === 'missing field') delete state.plan.unsaved;
    // A read that worked first (nothing to save), then failed: no list is asked for by itself.
    else state.plan.unsaved = [];
    const r = served('brief', state, post);
    if (reason === 'failed read') {
      const plan = { ...state.plan };
      delete plan.unsaved;
      r.rerender(r.view({ ...state, plan }));
    }
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.queryByText('No files in this step need saving')).toBeNull();
    expect(screen.getByRole('button', { name: /Looks right/ })).toHaveProperty('disabled', true);
    const save = screen.getByRole('button', { name: 'Save this step' });
    expect(save).toHaveProperty('disabled', false);
    expect(
      screen.getByText(
        'Saving lists the changed files. You review and select them, and only those are committed on main, in your name.',
      ),
    ).toBeTruthy();
    fireEvent.click(save);
    await screen.findByText('Git did not save this step.');
    expect(screen.getByRole('button', { name: /Looks right/ })).toHaveProperty('disabled', true);
    expect(r.onStep).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reload file list' }));
    await screen.findByText('abc1234');
    expect(post).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: /Looks right/ })).toHaveProperty('disabled', false);
    fireEvent.click(screen.getByRole('button', { name: /Looks right/ }));
    expect(r.onStep).toHaveBeenCalledOnce();
  },
);
it('served save failure retains the files and keeps Next waiting', async () => {
  const files = ['plan/brief.md', 'plan/notes.md'];
  const preview = { ok: false, preview: ['plan/brief.md'], candidates: files, fingerprint: 'a' };
  const post = vi
    .fn<Parameters<typeof studioActions>[0]>()
    .mockResolvedValueOnce(preview)
    .mockResolvedValueOnce({ ...preview, preview: files })
    .mockResolvedValueOnce({ ok: false, detail: 'Git could not save these files.' });
  const r = served('brief', facts(), post);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'plan/notes.md' }));
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toHaveProperty('disabled', false));
  fireEvent.click(save);
  await screen.findByText('Git could not save these files.');
  expect(post).toHaveBeenLastCalledWith('/api/save', { step: 'brief', fingerprint: 'a', files });
  // The person's selection survives the failure, ready to save again.
  for (const file of files)
    expect(screen.getByRole('checkbox', { name: file })).toHaveProperty('checked', true);
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
  expect(screen.getByRole('button', { name: /Looks right/ })).toHaveProperty('disabled', true);
  expect(r.onStep).not.toHaveBeenCalled();
});
it('served Read C-002 opens its row read only and closes it without a mutation', () => {
  const r = served('plan');
  const button = screen.getByRole('button', { name: 'Read C-002' });
  fireEvent.click(button);
  expect(screen.getByText('plan/changes/C-002-read.md')).toBeTruthy();
  expect(screen.getByText('Open the list')).toBeTruthy();
  expect(screen.getByText('See the saved note')).toBeTruthy();
  const row = button.closest('li');
  if (!row) throw new Error('Missing change row');
  expect(within(row).queryByRole('textbox')).toBeNull();
  expect(r.post).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(screen.queryByText('Open the list')).toBeNull();
});
it('served text questions show a hint without sending or starting a turn', () => {
  const state = facts();
  state.plan.unsaved = [];
  const brief = served('brief', state);
  expect(screen.getByText('Who can read notes?')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Answer in chat' })).toBeNull();
  fireEvent.click(screen.getByText('Answer in the chat on the right'));
  expect(brief.post).not.toHaveBeenCalled();
  expect(brief.onStep).not.toHaveBeenCalled();
});
it('empty served Journeys still starts its own step chat', () => {
  const journeys = served('journeys');
  fireEvent.click(screen.getByRole('button', { name: 'Write the journeys' }));
  expect(journeys.onStep).toHaveBeenCalledWith(
    { page: 'journeys', work: 'planning' },
    'Write the journeys',
  );
});
it('a disabled journey player explains that it waits for a playable prototype', () => {
  const r = render(wrap(<JourneysPage sample={sample} />));
  const play = screen.getAllByRole('button', { name: 'Play it' })[0];
  if (!play) throw new Error('Missing journey player');
  expect(play).toHaveProperty('disabled', true);
  expect(document.getElementById(play.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    'Waits for a playable prototype',
  );
  reasons(r.container);
});

it('a writing step with an unreadable preview never invents a zero file count', () => {
  const state = facts();
  delete state.plan.unsaved;
  state.chats = [{ id: 'writing', title: 'brief', state: 'running', agent: 'claude' }];
  const r = served('brief', state);
  // While the turn writes, the card says so and keeps Save for when it ends.
  expect(screen.getByRole('region', { name: /is working$/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save this step' })).toBeNull();
  expect(r.container.textContent).not.toContain('0 files');
  r.rerender(r.view({ ...state, chats: [] }));
  expect(screen.getByRole('button', { name: 'Save this step' })).toHaveProperty('disabled', false);
  expect(r.container.textContent).toContain('review and select');
  expect(r.container.textContent).not.toContain('0 files');
});
