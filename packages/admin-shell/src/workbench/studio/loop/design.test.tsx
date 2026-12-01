import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioActions as baseActions } from '../../app/actions.ts';
import { ServedPrototype } from '../../app/ServedPrototype.tsx';
import { studioPost } from '../../app/studio-post.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { CanvasBar } from './CanvasBar.tsx';
import { ServedBrand } from './ServedBrand.tsx';

const studioActions: typeof baseActions = (...args) => {
  const actions = baseActions(...args);
  const source = { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false };
  actions.snapshot = async () => ({ status: 'passed', source, proof: source, recordable: true });
  return actions;
};
async function record() {
  const button = await screen.findByRole('button', { name: 'Record version' });
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  fireEvent.click(button);
  await act(async () => {});
}

const noWork = async () => {};
function transport(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn(answer);
  return {
    fetch,
    actions: studioActions(
      studioPost(fetch as typeof globalThis.fetch, {}, noWork, vi.fn(), vi.fn(), 'Offline'),
    ),
  };
}

function brandFacts() {
  const state = loopFacts();
  if (!state.plan) throw new Error('missing plan');
  state.plan.brand = null;
  state.plan.theme = 'neutral';
  return state;
}

/** The product's own Neutral card, after the three offered starters. */
async function pickBrand() {
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Start from this one' }).at(-1) as HTMLElement,
  );
}

function deferred<T>() {
  let finish!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

describe('Brand saves before the person signs a commit', () => {
  it.each([{ files: [] }, { files: ['design/theme.ts'] }])(
    'requires a successful session save, including a clean save (%j)',
    async ({ files }) => {
      const post = vi.fn(async () => ({
        ok: true,
        files,
        commit: files.length ? 'abc' : undefined,
      }));
      const actions = studioActions(post);
      const onStep = vi.fn();
      const f = render(
        <LoopLocale>
          <ServedBrand state={brandFacts()} actions={actions} onStep={onStep} />
        </LoopLocale>,
      );
      await pickBrand();
      const approve = screen.getByRole('button', {
        name: 'Approve the brand',
      }) as HTMLButtonElement;
      expect(approve.disabled).toBe(true);
      expect(screen.getByText('Save this step first')).toBeTruthy();
      fireEvent.click(approve);
      expect(post).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Save this step' }));
      await waitFor(() =>
        expect(
          (screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement).disabled,
        ).toBe(false),
      );
      expect(post).toHaveBeenCalledExactlyOnceWith('/api/save', { step: 'brand' });
      f.unmount();
      render(
        <LoopLocale>
          <ServedBrand state={brandFacts()} actions={actions} />
        </LoopLocale>,
      );
      await pickBrand();
      expect(
        (screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement).disabled,
      ).toBe(true);
      post.mockResolvedValueOnce({ ok: true, files: [], commit: undefined });
      fireEvent.click(screen.getByRole('button', { name: 'Save this step' }));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Approve the brand' })).toHaveProperty(
          'disabled',
          false,
        ),
      );
      expect(post).toHaveBeenCalledTimes(2);
      expect(post).toHaveBeenLastCalledWith('/api/save', { step: 'brand' });
    },
  );

  it('keeps approval locked while saving, after a refusal and after a rejected save', async () => {
    const pending = deferred<unknown>();
    const post = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockRejectedValueOnce(new Error('Offline'));
    render(
      <LoopLocale>
        <ServedBrand state={brandFacts()} actions={studioActions(post)} />
      </LoopLocale>,
    );
    await pickBrand();
    fireEvent.click(screen.getByRole('button', { name: 'Save this step' }));
    expect(
      (screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await act(async () => pending.finish({ ok: false, detail: 'Wait for the design turn.' }));
    expect(screen.getByText('Wait for the design turn.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reload file list' }));
    await screen.findByText('The file list could not be loaded. Try again.');
    expect(
      (screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows Approve busy and its actual refusal through studioPost', async () => {
    const pending = deferred<Response>();
    const { actions, fetch } = transport(
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ ok: true, files: [] }))
        .mockReturnValueOnce(pending.promise),
    );
    render(
      <LoopLocale>
        <ServedBrand state={brandFacts()} actions={actions} />
      </LoopLocale>,
    );
    await pickBrand();
    fireEvent.click(screen.getByRole('button', { name: 'Save this step' }));
    const button = () =>
      screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement;
    await waitFor(() => expect(button().disabled).toBe(false));
    fireEvent.click(button());
    fireEvent.click(button());
    expect(button().disabled).toBe(true);
    expect(
      document.getElementById(button().getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Recording your approval');
    expect(fetch).toHaveBeenCalledTimes(2);
    await act(async () =>
      pending.finish(Response.json({ error: 'Save a commit before signing.' }, { status: 409 })),
    );
    expect(
      screen.getByText('Save a commit before signing.').closest('[role="status"]'),
    ).toBeTruthy();
    expect(button().disabled).toBe(false);
  });

  it('passes exactly Write the journeys to the Journeys action after approval', () => {
    const state = loopFacts();
    const onStep = vi.fn();
    render(
      <LoopLocale>
        <ServedBrand state={state} actions={studioActions(vi.fn())} onStep={onStep} />
      </LoopLocale>,
    );
    expect(screen.getByText('Approved by owner@example.test')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve the brand' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Write the journeys' }));
    expect(onStep).toHaveBeenCalledWith(
      expect.objectContaining({ page: 'journeys' }),
      'Write the journeys',
    );
  });
});

describe('Prototype action feedback', () => {
  it('keeps Record version busy through saving and the command, then shows the run result', async () => {
    const pending = deferred<unknown>();
    const actions = studioActions(vi.fn(() => pending.promise));
    const state = loopFacts();
    const f = render(
      <LoopLocale>
        <ServedPrototype state={state} actions={actions} />
      </LoopLocale>,
    );
    await record();
    expect(screen.getByRole('button', { name: 'Record version' }).getAttribute('aria-busy')).toBe(
      'true',
    );
    await act(async () => pending.finish({ ok: true, files: [] }));
    state.runs['version:C-001'] = { state: 'running' };
    f.rerender(
      <LoopLocale>
        <ServedPrototype state={state} actions={actions} />
      </LoopLocale>,
    );
    expect(screen.getByRole('button', { name: 'Record version' }).getAttribute('aria-busy')).toBe(
      'true',
    );
    state.runs['version:C-001'] = { state: 'failed', output: 'A current snapshot is required.' };
    f.rerender(
      <LoopLocale>
        <ServedPrototype state={state} actions={actions} />
      </LoopLocale>,
    );
    expect(
      screen.getByRole('button', { name: 'Record version' }).getAttribute('aria-busy'),
    ).toBeNull();
    expect(
      screen.getByText(/A current snapshot is required\./).closest('[role="status"]'),
    ).toBeTruthy();
  });

  it('waits for a recorded version, even if an approval callback exists', () => {
    const state = loopFacts();
    state.versions = [];
    const actions = studioActions(vi.fn());
    render(
      <LoopLocale>
        <ServedPrototype state={state} actions={actions} />
      </LoopLocale>,
    );
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('Record a version first')).toBeTruthy();
  });

  it('shows Approve progress and its refused sentence beside the button', async () => {
    const state = loopFacts();
    if (state.versions?.[0]) state.versions[0].approved = undefined;
    const pending = deferred<Response>();
    const { actions } = transport(() => pending.promise);
    render(
      <LoopLocale>
        <ServedPrototype state={state} actions={actions} />
      </LoopLocale>,
    );
    const button = () => screen.getByRole('button', { name: 'Approve v2' }) as HTMLButtonElement;
    fireEvent.click(button());
    expect(button().disabled).toBe(true);
    expect(
      document.getElementById(button().getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Recording your approval');
    await act(async () =>
      pending.finish(
        Response.json({ error: 'This version no longer matches its snapshot.' }, { status: 409 }),
      ),
    );
    expect(
      screen.getByText('This version no longer matches its snapshot.').closest('[role="status"]'),
    ).toBeTruthy();
    expect(button().disabled).toBe(false);
  });

  it.each(['save', 'run'])(
    'carries a refused Record %s sentence through studioPost',
    async (stage) => {
      const answer = vi.fn();
      if (stage === 'run') answer.mockResolvedValueOnce(Response.json({ ok: true, files: [] }));
      answer.mockResolvedValueOnce(
        Response.json({ error: 'Wait for the writing turn to finish.' }, { status: 409 }),
      );
      const { actions } = transport(answer);
      render(
        <LoopLocale>
          <ServedPrototype state={loopFacts()} actions={actions} />
        </LoopLocale>,
      );
      await record();
      await screen.findByText(/Wait for the writing turn to finish\./);
      expect(
        screen.getByText(/Wait for the writing turn to finish\./).closest('[role="status"]'),
      ).toBeTruthy();
    },
  );

  it('lists every selectable file so no review hides files', async () => {
    const files = Array.from({ length: 12 }, (_, i) => `prototype/file-${i}.ts`);
    const preview = { ok: false, preview: files, fingerprint: 'current' };
    const post = vi
      .fn()
      .mockResolvedValueOnce(preview)
      .mockResolvedValueOnce(preview)
      .mockResolvedValue({ ok: true, files });
    render(
      <LoopLocale>
        <ServedPrototype state={loopFacts()} actions={studioActions(post)} />
      </LoopLocale>,
    );
    await record();
    await screen.findByText('12 selected files');
    expect(screen.getByText('prototype/file-9.ts')).toBeTruthy();
    expect(screen.getByText('prototype/file-10.ts')).toBeTruthy();
    expect(screen.getAllByRole('checkbox')).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'I reviewed this file set' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save this reviewed set' }));
    // The saved set stays in the card's collapsed list, every path, never "and N more".
    await screen.findByText('12 saved files');
    for (const file of files) expect(screen.getByText(file)).toBeTruthy();
    expect(screen.queryByText(/and \d+ more/)).toBeNull();
  });

  it.each(['en', 'es'])('does not play an empty version or journey name (%s)', (locale) => {
    render(
      <LoopLocale locale={locale}>
        <CanvasBar view={{ version: '', step: 0, focus: 'both', data: 'full' }} />
      </LoopLocale>,
    );
    expect(
      screen.getByText(
        locale === 'en'
          ? /No recorded version selected.*No journey selected/
          : /No hay ninguna versi\u00f3n.*No hay ning\u00fan recorrido/,
      ),
    ).toBeTruthy();
  });
});
