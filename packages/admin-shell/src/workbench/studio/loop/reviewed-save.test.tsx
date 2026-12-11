import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type SaveResult, studioActions } from '../../app/actions.ts';
import { studioCatalog } from '../i18n/index.ts';
import { ReviewedSaveView } from './ReviewedSave.tsx';
import { type ReviewedSave, useReviewedSave } from './useReviewedSave.ts';

describe.each(['en', 'es'])('FU35 served review (%s)', (locale) => {
  const translator = createI18n({ catalogs: [studioCatalog], locale });
  const t = translator.forLocale(locale);
  const files = ['design/theme.ts', 'screens/NewView.tsx', 'screens/OldView.tsx'];
  const candidates = [...files, 'scratch/notes.md', 'scripts/local.ts'];
  const preview = { ok: false, preview: [], candidates, fingerprint: 'initial' };
  const selected = { ...preview, preview: files, fingerprint: 'reviewed' };
  function Wrapper({ children }: { children: ReactNode }) {
    return <I18nProvider translator={translator}>{children}</I18nProvider>;
  }
  function setup() {
    const actions = studioActions(vi.fn());
    const save = vi.spyOn(actions, 'save');
    const completed = vi.fn(async () => {});
    const hook = renderHook(
      ({ scope }) => useReviewedSave(actions, 'brand', scope, false, completed),
      { wrapper: Wrapper, initialProps: { scope: 'brand:1' } },
    );
    return { ...hook, save, completed };
  }
  it('asks the fingerprint of the ticked list and saves it with one click', async () => {
    const hook = setup();
    hook.save.mockImplementation(async (_step, proof, chosen) =>
      proof
        ? { ok: true, commit: 'saved', files: [...(chosen ?? [])] }
        : chosen
          ? { ...preview, preview: [...chosen], fingerprint: `ticked:${chosen.length}` }
          : preview,
    );
    await act(async () => hook.result.current.start());
    expect(hook.result.current.review?.files).toEqual([]);
    // Quick ticks: one question is out at a time, and only the latest list's answer counts.
    for (const file of files) act(() => hook.result.current.review?.toggle(file));
    expect(hook.result.current.review?.fingerprint).toBeUndefined();
    expect(hook.result.current.review?.checking).toBe(true);
    await act(async () => {});
    expect(hook.save).toHaveBeenCalledTimes(3);
    expect(hook.save).toHaveBeenLastCalledWith('brand', undefined, files);
    expect(hook.result.current.review?.fingerprint).toBe(`ticked:${files.length}`);
    expect(hook.result.current.review?.checking).toBeUndefined();
    expect(hook.completed).not.toHaveBeenCalled();
    const ui = render(<ReviewedSaveView save={requiredReview(hook.result.current.review)} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByText(t('studio.save.excluded'))).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'scratch/notes.md' })).toHaveProperty(
      'checked',
      false,
    );
    expect(screen.getAllByRole('button').map((button) => button.textContent)).not.toContain(
      'I reviewed this file set',
    );
    fireEvent.click(screen.getByRole('button', { name: t('studio.save.confirm') }));
    await waitFor(() => expect(hook.completed).toHaveBeenCalledOnce());
    expect(hook.save).toHaveBeenLastCalledWith('brand', `ticked:${files.length}`, files);
    expect(hook.save).toHaveBeenCalledTimes(4);
    expect(hook.result.current.review?.commit).toBe('saved');
    ui.unmount();
  });
  it('shows a changed set as changed since you looked, keeps a refused set to retry, and rechecks a tick', async () => {
    const hook = setup();
    hook.save
      .mockResolvedValueOnce(selected)
      .mockResolvedValueOnce({ ...selected, fingerprint: 'changed' })
      .mockResolvedValueOnce({
        ...selected,
        fingerprint: 'changed',
        refused: { file: files[1], reason: 'Temporary read failure' },
      })
      .mockResolvedValueOnce({ ok: true, files });
    await act(async () => hook.result.current.start());
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.save).toHaveBeenLastCalledWith('brand', 'reviewed', files);
    expect(hook.result.current.review?.phase).toBe('changed');
    expect(hook.result.current.review?.fingerprint).toBe('changed');
    const ui = render(<ReviewedSaveView save={requiredReview(hook.result.current.review)} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByText(t('studio.save.state.changed'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('studio.save.confirm') })).toHaveProperty(
      'disabled',
      false,
    );
    ui.unmount();
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.save).toHaveBeenLastCalledWith('brand', 'changed', files);
    expect(hook.result.current.review?.refusal).toEqual({
      file: files[1],
      reason: 'Temporary read failure',
    });
    expect(hook.completed).not.toHaveBeenCalled();
    await act(async () => hook.result.current.review?.confirm());
    expect(hook.save).toHaveBeenCalledTimes(4);
    expect(hook.save).toHaveBeenLastCalledWith('brand', 'changed', files);
    expect(hook.completed).toHaveBeenCalledOnce();
    hook.unmount();
    const edit = setup();
    let answer!: (result: SaveResult) => void;
    edit.save.mockResolvedValueOnce(selected).mockReturnValueOnce(
      new Promise((done) => {
        answer = done;
      }),
    );
    await act(async () => edit.result.current.start());
    act(() => edit.result.current.review?.toggle('design/theme.ts'));
    expect(edit.result.current.review?.fingerprint).toBeUndefined();
    expect(edit.result.current.review?.phase).toBe('preview');
    // Save waits while the new list's fingerprint is asked: no save without one.
    await act(async () => edit.result.current.review?.confirm());
    expect(edit.save).toHaveBeenCalledTimes(2);
    await act(async () => answer({ ...selected, preview: files.slice(1), fingerprint: 'less' }));
    expect(edit.result.current.review?.fingerprint).toBe('less');
    expect(edit.result.current.review?.files).toEqual(files.slice(1));
  });
  it('says the unknown-list heading once and offers reload without invisible review or a count', async () => {
    const hook = setup();
    hook.save.mockResolvedValue({ ok: false });
    await act(async () => hook.result.current.start());
    render(<ReviewedSaveView save={requiredReview(hook.result.current.review)} />, {
      wrapper: Wrapper,
    });
    expect(screen.getAllByText(t('studio.save.state.unknown'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: t('studio.save.reload') })).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: t('studio.save.confirm') })).toBeNull();
    expect(screen.queryByText(t('studio.save.count', { count: 0 }))).toBeNull();
  });
  it('ignores a late result after leaving and returning, and keeps partial commits out of approval', async () => {
    const hook = setup();
    let resolve!: (saved: SaveResult) => void;
    hook.save.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.start();
    });
    hook.rerender({ scope: 'brand:2' });
    hook.rerender({ scope: 'brand:1' });
    await act(async () => {
      resolve({ ok: true, commit: 'old', files });
      await pending;
    });
    expect(hook.result.current.review).toBeUndefined();
    expect(hook.completed).not.toHaveBeenCalled();
    hook.save.mockResolvedValueOnce({
      ok: false,
      commit: 'exists',
      files,
      detail: 'Recover the index',
    });
    await act(async () => hook.result.current.start());
    expect(hook.result.current.saved).toBe(false);
    expect(hook.result.current.review?.phase).toBe('recovery');
    expect(hook.result.current.review?.commit).toBe('exists');
    render(<ReviewedSaveView save={requiredReview(hook.result.current.review)} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByText('Recover the index')).toBeTruthy();
    expect(screen.queryByText(t('studio.save.count', { count: files.length }))).toBeNull();
  });
  it.each([
    ['refused', () => Promise.resolve({ ok: false, detail: 'A chat is running' })],
    ['failed', () => Promise.reject(new Error('offline'))],
  ])(
    'a %s recovery reload never lets a later empty reply count as saved',
    async (_name, failing) => {
      const hook = setup();
      hook.save.mockResolvedValueOnce({
        ok: false,
        commit: 'exists',
        files,
        detail: 'Recover the index',
      });
      await act(async () => hook.result.current.start());
      expect(hook.result.current.review?.phase).toBe('recovery');
      hook.save.mockImplementationOnce(failing as () => Promise<SaveResult>);
      await act(async () => hook.result.current.review?.reload());
      expect(hook.result.current.review?.phase).toBe('unknown');
      hook.save.mockResolvedValueOnce({ ok: true, files: [] });
      await act(async () => hook.result.current.review?.reload());
      // Fresh page: no Saved state, and nothing recorded or approved without its own save.
      expect(hook.result.current.review).toBeUndefined();
      expect(hook.result.current.saved).toBe(false);
      expect(hook.completed).not.toHaveBeenCalled();
      // Only a plain saved reply of its own completes it.
      hook.save.mockResolvedValueOnce({ ok: true, commit: 'plain', files });
      await act(async () => hook.result.current.start());
      expect(hook.result.current.review?.phase).toBe('saved');
      expect(hook.completed).toHaveBeenCalledOnce();
    },
  );
  it('names the changed files a planning save left out under its reason, in its own words', async () => {
    const actions = studioActions(vi.fn());
    const save = vi.spyOn(actions, 'save');
    const hook = renderHook(() => useReviewedSave(actions, 'brief', 'brief:1'), {
      wrapper: Wrapper,
    });
    const other = ['scratch/notes.md', 'scripts/local.ts'];
    // The server answers its reason and the files outside the save apart.
    save.mockResolvedValueOnce({
      ok: false,
      commit: 'exists',
      files: ['plan/brief.md'],
      other,
      detail: 'Recover the index',
    });
    await act(async () => hook.result.current.start());
    expect(hook.result.current.review).toMatchObject({ phase: 'recovery', leftOut: other });
    const ui = render(<ReviewedSaveView save={requiredReview(hook.result.current.review)} />, {
      wrapper: Wrapper,
    });
    expect(screen.getByText('Recover the index')).toBeTruthy();
    expect(screen.getByText(t('studio.loop.proto.save.other', { count: 2 }))).toBeTruthy();
    for (const file of other) expect(screen.getByText(file, { selector: 'li' })).toBeTruthy();
    ui.unmount();
    // A refused save names its left-out files too; the studio's own failure names none.
    save.mockResolvedValueOnce({ ok: false, other: other.slice(0, 1), detail: 'Hook refused' });
    await act(async () => hook.result.current.review?.reload());
    expect(hook.result.current.review).toMatchObject({
      phase: 'unknown',
      detail: 'Hook refused',
      leftOut: other.slice(0, 1),
    });
    save.mockRejectedValueOnce(new Error('offline'));
    await act(async () => hook.result.current.review?.reload());
    expect(hook.result.current.review?.detail).toBe(t('studio.save.failed'));
    expect(hook.result.current.review?.leftOut).toBeUndefined();
  });
  it('names no step in the recovery note: Prototype approval and Brand both read it', () => {
    for (const lang of ['en', 'es']) {
      const note = createI18n({ catalogs: [studioCatalog], locale: lang })
        .forLocale(lang)('studio.save.recoveryNote')
        .toLowerCase();
      expect(note).not.toMatch(/record|approv|registr|aprob/);
    }
  });
});

function requiredReview(review: ReviewedSave | undefined): ReviewedSave {
  if (!review) throw new Error('Missing file review');
  return review;
}

it('escapes control characters in selectable paths and keeps the original selection value', () => {
  const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
  const toggle = vi.fn();
  const path = 'screens/hidden\u001bview.tsx';
  render(
    <I18nProvider translator={translator}>
      <ReviewedSaveView
        save={{
          phase: 'preview',
          files: [],
          candidates: [path],
          toggle,
          confirm: vi.fn(),
          reload: vi.fn(),
        }}
      />
    </I18nProvider>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'screens/hidden\\u001bview.tsx' }));
  expect(toggle).toHaveBeenCalledWith(path);
  expect(screen.queryByText(path)).toBeNull();
});
