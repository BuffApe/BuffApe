import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { type SaveResult, type SaveStep, studioActions } from '../../app/actions.ts';
import { studioCatalog } from '../i18n/index.ts';
import { BriefPage } from './BriefPage.tsx';
import { SaveStep as SaveView, StepNotes } from './SaveStep.tsx';
import { usePlanningSave } from './usePlanningSave.ts';

function facts(files: string[] | undefined = undefined): StudioState {
  return {
    product: { name: 'Synthetic product', branch: 'main' },
    agents: { file: null, found: [] },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    runs: {},
    seeds: [],
    plan: { brief: null, milestones: [], changes: [], journeys: [], brand: null, unsaved: files },
  };
}

function pending() {
  let resolve!: (value: SaveResult) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<SaveResult>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const brief = { ok: true, commit: 'brief-commit', files: ['plan/brief.md'] };
const plan = {
  ok: true,
  commit: 'plan-commit',
  files: ['plan/roadmap.md', 'plan/changes/C-001.md'],
};

describe.each(['en', 'es'])('planning save ownership (%s)', (locale) => {
  const translator = createI18n({ catalogs: [studioCatalog], locale });
  const t = translator.forLocale(locale);
  function Wrapper({ children }: { children: ReactNode }) {
    return <I18nProvider translator={translator}>{children}</I18nProvider>;
  }
  function setup(step: SaveStep = 'brief', files?: string[]) {
    const actions = studioActions(vi.fn());
    const save = vi.spyOn(actions, 'save');
    const hook = renderHook(
      ({ step, state, writing }) => usePlanningSave(state, step, actions, writing),
      { initialProps: { step, state: facts(files), writing: false }, wrapper: Wrapper },
    );
    return { ...hook, save };
  }

  it('keeps an omitted protected Brief dirty and blocks Next until its changes are gone', async () => {
    const hook = setup('brief', ['plan/brief.md']);
    hook.save.mockResolvedValue({
      ok: false,
      preview: [],
      candidates: [],
      other: ['plan/brief.md'],
      fingerprint: 'protected-brief',
    });
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.save?.state).toBe('unknown');
    expect(hook.result.current.review?.other).toEqual(['plan/brief.md']);
    hook.rerender({ step: 'brief', state: facts([]), writing: false });
    expect(hook.result.current.save?.state).toBe('unknown');
    const next = vi.fn();
    const ui = render(
      <BriefPage sample={studioSample} draft={hook.result.current} onNext={next} />,
      { wrapper: Wrapper },
    );
    const button = screen.getByRole('button', { name: t('studio.loop.brief.next') });
    expect(button).toHaveProperty('disabled', true);
    button.click();
    expect(next).not.toHaveBeenCalled();
    expect(screen.getAllByText(t('studio.save.protectedChanged')).length).toBeGreaterThan(0);
    hook.save.mockResolvedValue({
      ok: false,
      preview: [],
      candidates: [],
      other: [],
      fingerprint: 'clean',
    });
    await act(async () => hook.result.current.review?.reload());
    expect(hook.result.current.save?.state).toBe('saved');
    expect(hook.result.current.review).toBeUndefined();
    ui.rerender(<BriefPage sample={studioSample} draft={hook.result.current} onNext={next} />);
    expect(screen.getByRole('button', { name: t('studio.loop.brief.next') })).toHaveProperty(
      'disabled',
      false,
    );
    expect(screen.getByText(t('studio.loop.planning.save.clean'))).toBeTruthy();
  });

  it('keeps Brief unsaved after a partial save leaves its own file, through polling', async () => {
    const hook = setup('brief', ['plan/brief.md', 'plan/notes.md']);
    const candidates = ['plan/brief.md', 'plan/notes.md'];
    hook.save
      .mockResolvedValueOnce({
        ok: false,
        preview: [candidates[0] as string],
        candidates,
        fingerprint: 'a',
      })
      .mockResolvedValueOnce({
        ok: false,
        preview: ['plan/notes.md'],
        candidates,
        other: ['plan/brief.md'],
        fingerprint: 'notes',
      })
      .mockResolvedValueOnce({
        ok: true,
        commit: 'notes-commit',
        files: ['plan/notes.md'],
        other: ['plan/brief.md'],
      });
    await act(async () => hook.result.current.onSave?.());
    act(() => hook.result.current.review?.toggle('plan/brief.md'));
    act(() => hook.result.current.review?.toggle('plan/notes.md'));
    await act(async () => hook.result.current.review?.review());
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.save).toHaveBeenLastCalledWith('brief', 'notes', ['plan/notes.md']);
    for (const poll of [1, 2]) {
      hook.rerender({ step: 'brief', state: facts(['plan/brief.md']), writing: false });
      expect(hook.result.current.save?.state, `poll ${poll}`).toBe('unknown');
    }
    const next = vi.fn();
    render(<BriefPage sample={studioSample} draft={hook.result.current} onNext={next} />, {
      wrapper: Wrapper,
    });
    const button = screen.getByRole('button', { name: t('studio.loop.brief.next') });
    expect(button).toHaveProperty('disabled', true);
    expect(
      document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe(t('studio.loop.planning.why.save'));
    button.click();
    expect(next).not.toHaveBeenCalled();
  });

  function nextOpen(draft: ReturnType<typeof usePlanningSave>) {
    const ui = render(<BriefPage sample={studioSample} draft={draft} onNext={vi.fn()} />, {
      wrapper: Wrapper,
    });
    const button = screen.getByRole('button', { name: t('studio.loop.brief.next') });
    const open = !(button as HTMLButtonElement).disabled;
    ui.unmount();
    return open;
  }

  it.each([
    { saved: ['plan/notes.md'], left: ['plan/brief.md'], state: 'unknown' },
    { saved: ['plan/brief.md', 'plan/notes.md'], left: [], state: 'saved' },
  ])('reads $state right after confirming a save that leaves $left out', async (row) => {
    const hook = setup('brief', ['plan/brief.md', 'plan/notes.md']);
    const candidates = ['plan/brief.md', 'plan/notes.md'];
    const set = { ok: false, preview: row.saved, candidates, other: row.left, fingerprint: 'set' };
    hook.save
      .mockResolvedValueOnce(set)
      .mockResolvedValueOnce(set)
      .mockResolvedValueOnce({ ok: true, commit: 'set-commit', files: row.saved, other: row.left });
    await act(async () => hook.result.current.onSave?.());
    await act(async () => hook.result.current.review?.review());
    await act(async () => hook.result.current.review?.confirm());
    // No poll yet: the reply alone decides.
    expect(hook.result.current.review?.phase).toBe(row.left.length ? undefined : 'saved');
    expect(hook.result.current.save?.state).toBe(row.state);
    expect(nextOpen(hook.result.current)).toBe(row.state === 'saved');
    if (!row.left.length) return;
    // The person set the left-out Brief aside: the next poll lists none of the step's files.
    hook.rerender({ step: 'brief', state: facts(['plan/roadmap.md']), writing: false });
    expect(hook.result.current.save?.state).toBe('saved');
    expect(nextOpen(hook.result.current)).toBe(true);
  });

  it('settles Brief after a recovered save once its own file is clean beside a personal file', async () => {
    const hook = setup('brief', ['plan/brief.md']);
    const own = {
      ok: false,
      preview: ['plan/brief.md'],
      candidates: ['plan/brief.md', 'friction.md'],
      other: ['friction.md'],
      fingerprint: 'brief',
    };
    hook.save
      .mockResolvedValueOnce(own)
      .mockResolvedValueOnce(own)
      .mockResolvedValueOnce({
        ok: false,
        commit: 'brief-commit',
        files: ['plan/brief.md'],
        other: ['friction.md'],
        detail: 'Synthetic index failure',
      })
      // Fixed: only the person's own file is still changed, so each reload offers nothing.
      .mockResolvedValue({
        ok: false,
        preview: [],
        candidates: ['friction.md'],
        other: ['friction.md'],
        fingerprint: 'personal',
      });
    await act(async () => hook.result.current.onSave?.());
    await act(async () => hook.result.current.review?.review());
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.result.current.review?.phase).toBe('recovery');
    expect(hook.result.current.save?.state).toBe('unknown');
    expect(nextOpen(hook.result.current)).toBe(false);
    hook.rerender({ step: 'brief', state: facts([]), writing: false });
    for (let reload = 1; reload <= 3 && hook.result.current.review; reload++)
      await act(async () => hook.result.current.review?.reload());
    expect(hook.save.mock.calls.length).toBeGreaterThan(3);
    expect(hook.result.current.save?.state).toBe('saved');
    expect(hook.result.current.review).toBeUndefined();
    expect(nextOpen(hook.result.current)).toBe(true);
  });

  it('offers Reload when a review is left listing only protected files', async () => {
    const hook = setup('plan', ['plan/roadmap.md', 'plan/changes/C-001.md']);
    const own = ['plan/roadmap.md'];
    hook.save
      .mockResolvedValueOnce({
        ok: false,
        preview: own,
        candidates: own,
        other: ['plan/changes/C-001.md'],
        fingerprint: 'a',
      })
      // Someone else saved the roadmap: only the protected change file is still changed.
      .mockResolvedValueOnce({
        ok: false,
        preview: [],
        candidates: [],
        other: ['plan/changes/C-001.md'],
        fingerprint: 'b',
      })
      .mockResolvedValueOnce({
        ok: false,
        preview: [],
        candidates: [],
        other: [],
        fingerprint: 'c',
      });
    await act(async () => hook.result.current.onSave?.());
    await act(async () => hook.result.current.review?.review());
    expect(hook.result.current.why).toBe(t('studio.save.protectedChanged'));
    expect(hook.result.current.save?.state).toBe('unknown');
    const ui = render(<StepNotes draft={hook.result.current} agent="Synthetic agent" />, {
      wrapper: Wrapper,
    });
    await act(async () => screen.getByRole('button', { name: t('studio.save.reload') }).click());
    expect(hook.save).toHaveBeenCalledTimes(3);
    expect(hook.result.current.save?.state).toBe('saved');
    expect(hook.result.current.why).toBeUndefined();
    ui.rerender(<StepNotes draft={hook.result.current} agent="Synthetic agent" />);
    expect(screen.getByText(t('studio.loop.planning.save.clean'))).toBeTruthy();
  });

  it('drops completed Brief feedback on Plan before another poll', async () => {
    const hook = setup();
    hook.save.mockResolvedValue(brief);
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.save).toMatchObject({
      state: 'saved',
      commit: brief.commit,
      files: brief.files,
    });
    const state = facts();
    hook.rerender({ step: 'plan', state, writing: false });
    expect(hook.result.current.save).toMatchObject({ state: 'unknown', unlisted: true, files: [] });
    expect(hook.result.current.save?.commit).toBeUndefined();
    hook.rerender({ step: 'brief', state, writing: false });
    expect(hook.result.current.save?.commit).toBeUndefined();
  });

  it.each(['success', 'refusal', 'rejection'] as const)(
    'ignores an old-step pending %s, even after returning to Brief',
    async (outcome) => {
      const hook = setup();
      const request = pending();
      hook.save.mockReturnValueOnce(request.promise).mockResolvedValue(plan);
      let saving: Promise<void> | undefined;
      act(() => {
        saving = Promise.resolve(hook.result.current.onSave?.());
      });
      expect(hook.result.current.save?.state).toBe('saving');
      hook.rerender({ step: 'plan', state: facts(['plan/roadmap.md']), writing: false });
      expect(hook.result.current.save).toMatchObject({
        state: 'unknown',
        files: [],
      });
      expect(hook.result.current.review?.detail).toBeUndefined();
      hook.rerender({ step: 'brief', state: facts(), writing: false });
      await act(async () => {
        if (outcome === 'rejection') request.reject(new Error('Synthetic failure'));
        else
          request.resolve(
            outcome === 'success' ? brief : { ...brief, ok: false, detail: 'Old refusal' },
          );
        await saving;
      });
      expect(hook.result.current.save).toMatchObject({ state: 'unknown', files: [] });
      expect(hook.result.current.save?.commit).toBeUndefined();
      expect(hook.result.current.review?.detail).toBeUndefined();
      hook.rerender({ step: 'plan', state: facts(), writing: false });
      await act(async () => hook.result.current.onSave?.());
      expect(hook.result.current.save).toMatchObject({
        state: 'saved',
        commit: plan.commit,
        files: plan.files,
      });
      expect(hook.save.mock.calls.map(([step]) => step)).toEqual(['brief', 'plan']);
    },
  );

  it('clears a saved result when fresh polling reports new Plan edits', async () => {
    const hook = setup('plan');
    hook.save.mockResolvedValue(plan);
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.save?.commit).toBe(plan.commit);
    hook.rerender({ step: 'plan', state: facts(['plan/changes/C-002.md']), writing: false });
    expect(hook.result.current.save).toMatchObject({
      state: 'unknown',
      files: [],
    });
    expect(hook.result.current.save?.commit).toBeUndefined();
  });

  it('keeps the review through polling, then leaves other steps’ unsaved files outside this save', async () => {
    const hook = setup('brief', ['plan/brief.md', 'plan/roadmap.md']);
    hook.save.mockResolvedValueOnce({
      ok: false,
      preview: brief.files,
      candidates: [...brief.files, 'plan/roadmap.md'],
      fingerprint: 'brief',
    });
    await act(async () => hook.result.current.onSave?.());
    hook.rerender({
      step: 'brief',
      state: facts(['plan/brief.md', 'plan/roadmap.md']),
      writing: false,
    });
    expect(hook.result.current.review?.phase).toBe('preview');
    hook.save.mockResolvedValueOnce({ ...brief, other: ['plan/roadmap.md'] });
    await act(async () => hook.result.current.onSave?.());
    hook.rerender({ step: 'brief', state: facts(['plan/roadmap.md']), writing: false });
    expect(hook.result.current.save).toMatchObject({ state: 'saved', commit: brief.commit });
    hook.rerender({ step: 'brief', state: facts([]), writing: false });
    expect(hook.result.current.save).toMatchObject({ state: 'saved', commit: brief.commit });
  });

  it('keeps partial-commit recovery through polling and clears it on navigation', async () => {
    const hook = setup('plan');
    hook.save.mockResolvedValue({ ...plan, ok: false, detail: 'Synthetic index failure' });
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.review?.detail).toBe('Synthetic index failure');
    expect(hook.result.current.save?.commit).toBe(plan.commit);
    hook.rerender({ step: 'plan', state: facts(['plan/roadmap.md']), writing: false });
    expect(hook.result.current.review?.phase).toBe('recovery');
    expect(hook.result.current.save?.commit).toBe(plan.commit);
    hook.save.mockRejectedValue(new Error('Synthetic failure'));
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.review?.detail).toBe(t('studio.save.failed'));
    hook.rerender({ step: 'journeys', state: facts(), writing: false });
    expect(hook.result.current.review?.detail).toBeUndefined();
  });

  it('keeps a staged-tree refusal unsaved without a commit', async () => {
    const hook = setup('plan', ['plan/roadmap.md']);
    hook.save.mockResolvedValue({
      ok: false,
      preview: ['plan/roadmap.md'],
      fingerprint: 'formatted',
      changed: ['plan/roadmap.md'],
      detail: 'A repository check changed these files after review',
    });
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.save).toMatchObject({
      state: 'unknown',
      files: ['plan/roadmap.md'],
    });
    expect(hook.result.current.save?.commit).toBeUndefined();
    expect(hook.result.current.review?.phase).toBe('preview');
  });

  it.each([
    ['unconfirmed commit', ['plan/roadmap.md']],
    ['unconfirmed commit, no list', undefined],
  ])('never shows ok:false with a commit as saved (%s)', async (_name, files) => {
    const hook = setup('plan', files);
    hook.save.mockResolvedValue({
      ...plan,
      ok: false,
      detail: 'A commit exists, but what it contains could not be confirmed',
    });
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.save?.state).toBe('unknown');
    expect(hook.result.current.review?.detail).toContain('could not be confirmed');
  });

  it('keeps Brand unsaved after a staged-tree refusal until a fresh review and confirmation', async () => {
    const hook = setup('brand');
    const files = ['design/theme.ts'];
    const selected = { ok: false, preview: files, candidates: files, fingerprint: 'reviewed' };
    hook.save
      .mockResolvedValueOnce(selected)
      .mockResolvedValueOnce(selected)
      .mockResolvedValueOnce({
        ...selected,
        changed: files,
        detail: 'A repository check changed these files',
      })
      .mockResolvedValueOnce({ ...selected, fingerprint: 'formatted' })
      .mockResolvedValueOnce({ ok: true, commit: 'fresh', files });
    await act(async () => hook.result.current.onSave?.());
    await act(async () => hook.result.current.review?.review());
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.result.current.review?.phase).toBe('changed');
    expect(hook.result.current.review?.commit).toBeUndefined();
    expect(hook.result.current.save?.state).not.toBe('saved');
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.save).toHaveBeenCalledTimes(3);
    await act(async () => hook.result.current.review?.review());
    expect(hook.result.current.save?.state).not.toBe('saved');
    expect(hook.result.current.review?.reviewed).toBe('formatted');
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.save).toHaveBeenLastCalledWith('brand', 'formatted', files);
    expect(hook.result.current.save).toMatchObject({ state: 'saved', commit: 'fresh' });
  });

  it.each(['brief', 'plan', 'journeys', 'structure', 'brand', 'prototype'] as const)(
    "does not claim a commit of unreviewed files in %s's first state",
    (step) => {
      const hook = setup(step);
      const save = hook.result.current.save;
      if (!save) throw new Error('Missing save state');
      render(<SaveView save={save} agent="Synthetic agent" onSave={hook.result.current.onSave} />, {
        wrapper: Wrapper,
      });
      expect(screen.getByText(t('studio.save.firstTitle'))).toBeTruthy();
      expect(screen.getByText(t('studio.save.firstNote', { branch: 'main' }))).toBeTruthy();
      expect(screen.queryByText(t('studio.loop.planning.save.unknown'))).toBeNull();
      expect(screen.queryByText(t('studio.loop.planning.save.unlisted'))).toBeNull();
    },
  );

  it("keeps a failed retry from reusing the previous operation's commit", async () => {
    const hook = setup('plan');
    hook.save
      .mockResolvedValueOnce(plan)
      .mockRejectedValueOnce(new Error('Synthetic retry failure'));
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.save?.commit).toBe(plan.commit);
    await act(async () => hook.result.current.onSave?.());
    expect(hook.result.current.review?.detail).toBe(t('studio.save.failed'));
    expect(hook.result.current.save).toMatchObject({ state: 'unknown', files: [] });
    expect(hook.result.current.save?.commit).toBeUndefined();
  });

  it('keeps the synchronous save lock and waits for any planning writer', async () => {
    const hook = setup('plan', ['plan/roadmap.md']);
    const request = pending();
    hook.save.mockReturnValue(request.promise);
    let saving: Promise<void> | undefined;
    act(() => {
      saving = Promise.resolve(hook.result.current.onSave?.());
      void hook.result.current.onSave?.();
    });
    expect(hook.save).toHaveBeenCalledTimes(1);
    await act(async () => {
      request.resolve({ ok: false });
      await saving;
    });
    expect(hook.result.current.review?.detail).toBe(t('studio.save.failed'));
    const state = facts(['plan/roadmap.md']);
    state.chats = [
      {
        id: 'brief',
        title: 'brief',
        agent: 'codex',
        state: 'running',
      },
    ];
    hook.rerender({ step: 'plan', state, writing: false });
    expect(hook.result.current.save?.state).toBe('writing');
    expect(hook.result.current.review).toBeUndefined();
    await act(async () => hook.result.current.onSave?.());
    expect(hook.save).toHaveBeenCalledTimes(1);
  });

  it.each([
    { files: undefined, state: 'unknown' },
    { files: [], state: 'saved' },
    { files: ['plan/brief.md'], state: 'saved' },
    { files: ['plan/roadmap.md', 'plan/changes/C-001.md', 'plan/brief.md'], state: 'unknown' },
  ])('renders per-step cleanliness after navigation: $files', async ({ files, state }) => {
    const hook = setup();
    hook.save.mockResolvedValue(brief);
    await act(async () => hook.result.current.onSave?.());
    hook.rerender({ step: 'plan', state: facts(files), writing: false });
    const save = hook.result.current.save;
    expect(save?.files).toEqual([]);
    expect(save?.commit).toBeUndefined();
    expect(save?.state).toBe(state);
    if (!save) throw new Error('Missing save state');
    render(<SaveView save={save} agent="Synthetic agent" onSave={hook.result.current.onSave} />, {
      wrapper: Wrapper,
    });
    const label =
      state === 'saved' ? t('studio.loop.planning.save.clean') : t('studio.save.firstTitle');
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText(/brief-commit|plan\/brief.md/)).toBeNull();
  });
});
