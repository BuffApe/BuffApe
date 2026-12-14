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
      studioPost(
        fetch as typeof globalThis.fetch,
        {},
        noWork,
        vi.fn(),
        vi.fn(),
        'Offline',
        'no answer yet',
      ),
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
  const approveButton = () =>
    screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement;

  it('lists its own files on opening: a clean list approves with no Save click', async () => {
    const post = vi.fn(async () => ({ ok: true, files: [] }));
    render(
      <LoopLocale>
        <ServedBrand state={brandFacts()} actions={studioActions(post as never)} />
      </LoopLocale>,
    );
    await pickBrand();
    await waitFor(() => expect(approveButton().disabled).toBe(false));
    expect(screen.queryByRole('button', { name: 'Save this step' })).toBeNull();
    // Only lists were asked for: nothing was confirmed or committed without a click.
    expect(post).toHaveBeenCalledWith('/api/save', { step: 'brand' });
    for (const [, body] of post.mock.calls as unknown as [string, object][])
      expect(body).toEqual({ step: 'brand' });
  });

  it('one Approve press saves the listed design files, then signs that commit', async () => {
    const file = 'design/theme.ts';
    const post = vi.fn(async (url: string, body?: { fingerprint?: string }) =>
      url === '/api/save'
        ? body?.fingerprint
          ? { ok: true, files: [file], commit: 'abc' }
          : { ok: false, preview: [file], candidates: [file], fingerprint: 'f1' }
        : { error: 'Stop here.' },
    );
    render(
      <LoopLocale>
        <ServedBrand state={brandFacts()} actions={studioActions(post as never)} />
      </LoopLocale>,
    );
    await pickBrand();
    // No separate Save: Approve is ready while the files are still unsaved.
    await waitFor(() => expect(approveButton().disabled).toBe(false));
    expect(screen.queryByText('Save this step first')).toBeNull();
    fireEvent.click(approveButton());
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/approve', expect.objectContaining({ kind: 'brand' })),
    );
    const calls = post.mock.calls as unknown as [string, { fingerprint?: string }?][];
    const committed = calls.findIndex(([url, body]) => url === '/api/save' && body?.fingerprint);
    const signed = calls.findIndex(([url]) => url === '/api/approve');
    expect(calls[committed]).toEqual([
      '/api/save',
      { step: 'brand', fingerprint: 'f1', files: [file] },
    ]);
    expect(signed).toBeGreaterThan(committed);
  });

  it('signs nothing when the save in Approve is refused, and says why', async () => {
    const file = 'design/theme.ts';
    const post = vi.fn(async (url: string, body?: { fingerprint?: string }) =>
      url === '/api/save'
        ? body?.fingerprint
          ? { ok: false, detail: 'The files changed. Look again.' }
          : { ok: false, preview: [file], candidates: [file], fingerprint: 'f1' }
        : { error: 'Must not sign.' },
    );
    render(
      <LoopLocale>
        <ServedBrand state={brandFacts()} actions={studioActions(post as never)} />
      </LoopLocale>,
    );
    await pickBrand();
    await waitFor(() => expect(approveButton().disabled).toBe(false));
    fireEvent.click(approveButton());
    await screen.findByText('The files changed. Look again.');
    expect(post.mock.calls.some(([url]) => url === '/api/approve')).toBe(false);
  });

  it('See all three goes back to the three, with the look in use marked', async () => {
    const post = vi.fn(async () => ({ ok: true, files: [] }));
    const onStep = vi.fn();
    render(
      <LoopLocale>
        <ServedBrand state={brandFacts()} actions={studioActions(post)} onStep={onStep} />
      </LoopLocale>,
    );
    await pickBrand();
    expect(approveButton()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^(See all three|Brand)$/ }));
    expect(screen.queryByRole('button', { name: 'Approve the brand' })).toBeNull();
    expect(screen.getByText('In use')).toBeTruthy();
    const asked = onStep.mock.calls.length;
    // Back to the look in use: the page returns to it, and the agent is not asked again.
    fireEvent.click(screen.getByRole('button', { name: 'Keep this one' }));
    expect(approveButton()).toBeTruthy();
    expect(onStep).toHaveBeenCalledTimes(asked);
  });

  it('shows Approve busy and its actual refusal through studioPost', async () => {
    const pending = deferred<Response>();
    const { actions, fetch } = transport(
      vi.fn((url: unknown) =>
        String(url).includes('/api/save')
          ? Promise.resolve(Response.json({ ok: true, files: [] }))
          : pending.promise,
      ) as unknown as () => Promise<Response>,
    );
    render(
      <LoopLocale>
        <ServedBrand state={brandFacts()} actions={actions} />
      </LoopLocale>,
    );
    await pickBrand();
    await waitFor(() => expect(approveButton().disabled).toBe(false));
    fireEvent.click(approveButton());
    fireEvent.click(approveButton());
    expect(approveButton().disabled).toBe(true);
    expect(
      document.getElementById(approveButton().getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Recording your approval');
    const approvals = () =>
      (fetch.mock.calls as unknown as [unknown][]).filter(
        ([url]) => !String(url).includes('/api/save'),
      );
    expect(approvals()).toHaveLength(1);
    await act(async () =>
      pending.finish(Response.json({ error: 'Save a commit before signing.' }, { status: 409 })),
    );
    expect(
      screen.getByText('Save a commit before signing.').closest('[role="status"]'),
    ).toBeTruthy();
    expect(approveButton().disabled).toBe(false);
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
    const post = vi.fn().mockResolvedValueOnce(preview).mockResolvedValue({ ok: true, files });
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
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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
