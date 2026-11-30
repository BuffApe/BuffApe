import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import workbenchWords from '../i18n/en.ts';
import { Composer } from '../studio/frame/Composer.tsx';
import en from '../studio/i18n/work.en.ts';
import es from '../studio/i18n/work.es.json';
import { studioActions } from './actions.ts';
import { useChatTarget } from './chat-target.ts';
import { StudioPages } from './pages.tsx';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';
import { codingPrerequisite } from './work.ts';

const words = { en, es };
function facts() {
  const state = loopFacts();
  const change = state.plan?.changes[0];
  if (!change) throw new Error('fixture');
  state.plan?.changes.push({
    ...change,
    id: 'C-002',
    title: 'Second change',
    branch: 'change/C-002',
  });
  return state;
}

function draw(state: StudioState, locale: 'en' | 'es' = 'en') {
  const actions = studioActions(vi.fn());
  const go = vi.fn();
  actions.go = go;
  const onStep = vi.fn();
  const ui = render(
    <LoopLocale locale={locale}>
      <StudioPages state={state} page="work" actions={actions} onStep={onStep} />
    </LoopLocale>,
  );
  const rerender = (page: 'work' | 'prototype' = 'work') =>
    ui.rerender(
      <LoopLocale locale={locale}>
        <StudioPages state={state} page={page} actions={actions} onStep={onStep} />
      </LoopLocale>,
    );
  return { ...ui, go, onStep, rerender };
}

describe.each(['en', 'es'] as const)('%s served Work prerequisites', (locale) => {
  const w = words[locale];
  it('keeps coding controls out of the list before a selection', () => {
    draw(facts(), locale);
    expect(screen.queryByRole('button', { name: w['studio.work.compose'] })).toBeNull();
  });
  it.each(['missing', 'unapproved', 'old-version', 'unknown'] as const)(
    'explains %s without a coding route',
    (kind) => {
      const state = facts();
      if (kind === 'missing') state.versions = [];
      if (kind === 'unknown') delete state.versions;
      if (kind === 'unapproved' && state.versions?.[0]) delete state.versions[0].approved;
      if (kind === 'old-version' && state.versions?.[0]?.approved)
        state.versions[0].approved.version = 1;
      const { go, rerender } = draw(state, locale);
      fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
      if (kind === 'missing' || kind === 'unknown') {
        expect(screen.getByText(w[`studio.work.reason.${kind}`])).toBeTruthy();
        expect(screen.getByRole('button', { name: w['studio.work.compose'] })).toHaveProperty(
          'disabled',
          true,
        );
        const open = screen.getByRole('button', { name: w['studio.work.open'] });
        expect(open).toHaveProperty('disabled', false);
        expect(go).not.toHaveBeenCalled();
        fireEvent.click(open);
      } else {
        expect(codingPrerequisite(state, 'C-001')).toMatchObject({
          status: 'unapproved',
          version: 2,
        });
        expect(screen.queryByRole('button', { name: w['studio.work.compose'] })).toBeNull();
      }
      expect(go).toHaveBeenCalledExactlyOnceWith('prototype');
      expect(screen.queryByText(w['studio.work.status.ready'])).toBeNull();
      rerender('prototype');
      expect(screen.getByText('C-001 · Notes')).toBeTruthy();
      if (kind === 'unapproved' || kind === 'old-version') {
        expect(screen.getByRole('button', { name: /(?:Approve|Aprobar) v2/ })).toBeTruthy();
      }
    },
  );
  it('counts the signatures of a newer version that waits, and still keeps coding closed', () => {
    const state = facts();
    const record = state.versions?.[0];
    if (!record?.approved) throw new Error('fixture');
    record.approved.version = 1;
    const signature = record.approved.approval.signatures[0];
    if (!signature) throw new Error('fixture');
    const rule = { kind: 'two' as const, of: ['owner@example.test', 'b@example.test'] };
    record.pending = { version: 2, approval: { kind: 'prototype', rule, signatures: [signature] } };
    const { go, rerender } = draw(state, locale);
    fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
    expect(codingPrerequisite(state, 'C-001')).toMatchObject({
      status: 'unapproved',
      version: 2,
      newer: { signed: 1, needed: 2 },
    });
    expect(screen.queryByRole('button', { name: w['studio.work.compose'] })).toBeNull();
    expect(go).toHaveBeenCalledExactlyOnceWith('prototype');
    rerender('prototype');
    expect(screen.getByText('C-001 · Notes')).toBeTruthy();
    expect(screen.getByRole('button', { name: /(?:Approve|Aprobar) v2/ })).toBeTruthy();
    expect(
      screen.getByText(
        locale === 'en'
          ? 'v2 waits for 1 more signature; v1 stays approved.'
          : 'v2 espera 1 firma más; v1 sigue aprobada.',
      ),
    ).toBeTruthy();
  });
  it('keeps Prototype navigation on the selected change instead of the open branch', () => {
    const { go, rerender } = draw(facts(), locale);
    fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-002 / }));
    fireEvent.click(screen.getByRole('button', { name: w['studio.work.open'] }));
    expect(go).toHaveBeenCalledExactlyOnceWith('prototype');
    rerender('prototype');
    expect(screen.getByText('C-002 \u00b7 Second change')).toBeTruthy();
    expect(screen.queryByText('C-001 \u00b7 Notes')).toBeNull();
  });
  it('sends only the approved selection and clears the composer on selection changes', async () => {
    const { container, onStep } = draw(facts(), locale);
    fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
    fireEvent.click(screen.getByRole('button', { name: w['studio.work.compose'] }));
    const composer = container.querySelector('[data-composer-change="C-001"]');
    if (!composer) throw new Error('composer');
    const box = within(composer as HTMLElement).getByRole('textbox');
    fireEvent.change(box, { target: { value: '  Build Notes  ' } });
    fireEvent.click(
      within(composer as HTMLElement).getByRole('button', { name: w['studio.work.send'] }),
    );
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'work', work: 'coding', change: 'C-001' },
        'Build Notes',
      ),
    );
    fireEvent.change(box, { target: { value: 'Old words' } });
    fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-002 / }));
    expect(container.querySelector('[data-composer-change="C-002"]')).toBeTruthy();
    expect(screen.queryByDisplayValue('Old words')).toBeNull();
    expect(screen.getByRole('button', { name: w['studio.work.send'] })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: w['studio.work.clear'] }));
    expect(container.querySelector('[data-composer-change=""]')).toBeTruthy();
    expect(onStep).toHaveBeenCalledTimes(1);
  });

  it('shows a brief sent state on success and keeps the draft on refusal', async () => {
    vi.useFakeTimers();
    try {
      const { onStep } = draw(facts(), locale);
      onStep.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
      fireEvent.click(screen.getByRole('button', { name: w['studio.work.compose'] }));
      const box = screen.getByRole('textbox', { name: w['studio.work.message'] });
      const send = screen.getByRole('button', { name: w['studio.work.send'] });
      const sentLabel = locale === 'en' ? 'Request sent' : 'Solicitud enviada';
      fireEvent.change(box, { target: { value: 'Build Notes' } });
      await act(async () => fireEvent.click(send));
      expect(box).toHaveProperty('value', 'Build Notes');
      expect(screen.queryByRole('button', { name: sentLabel })).toBeNull();
      await act(async () => fireEvent.click(send));
      const sent = screen.getByRole('button', { name: sentLabel });
      expect(sent).toHaveProperty('disabled', false);
      expect(sent.getAttribute('aria-disabled')).toBe('true');
      expect(box).toHaveProperty('value', '');
      fireEvent.click(sent);
      expect(onStep).toHaveBeenCalledTimes(2);
      act(() => vi.advanceTimersByTime(3000));
      expect(screen.getByRole('button', { name: w['studio.work.send'] })).toHaveProperty(
        'disabled',
        true,
      );
      fireEvent.change(box, { target: { value: 'Build more' } });
      expect(send).toHaveProperty('disabled', false);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('blocks click and Enter in an already open composer with a prerequisite reason', () => {
  const onSend = vi.fn();
  render(
    <LoopLocale>
      <Composer
        agent={{
          name: 'Codex',
          about: 'C-001',
          messages: [],
          turn: { blockingReason: 'Needs approval' },
        }}
        onSend={onSend}
      />
    </LoopLocale>,
  );
  const box = screen.getByRole('textbox');
  fireEvent.change(box, { target: { value: 'Build' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(onSend).not.toHaveBeenCalled();
  expect(box).toHaveProperty('disabled', true);
  expect(screen.getByText('Needs approval')).toBeTruthy();
});

it.each(['version', 'selection'])(
  'guards coding targets before creation and after a stale %s',
  async (kind) => {
    const state = facts();
    const actions = studioActions(vi.fn());
    let resolve!: (value: Awaited<ReturnType<typeof actions.newChat>>) => void;
    actions.newChat = vi.fn(async () => undefined);
    actions.send = vi.fn();
    const select = vi.fn();
    let send!: ReturnType<typeof useChatTarget>;
    const generation = { current: 0 };
    function Harness() {
      send = useChatTarget(state, actions, select, generation);
      return null;
    }
    const ui = render(<Harness />);
    const body: NewChat = { page: 'work', work: 'coding', change: 'C-001' };
    await act(async () => {
      expect(await send({ ...body, change: undefined }, 'Build')).toBe(false);
    });
    expect(actions.newChat).not.toHaveBeenCalled();
    actions.newChat = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<typeof actions.newChat>>>((done) => {
          resolve = done;
        }),
    );
    let pending!: Promise<boolean>;
    act(() => {
      pending = send(body, 'Build');
    });
    const latest = state.versions?.[0]?.versions.at(-1);
    if (!latest) throw new Error('fixture');
    if (kind === 'version') state.versions?.[0]?.versions.push({ ...latest, version: 3 });
    else generation.current++;
    ui.rerender(<Harness />);
    await act(async () => {
      resolve({
        ...body,
        id: 'coding',
        title: 'work',
        agent: 'codex',
        state: 'idle',
        messages: [],
      });
      expect(await pending).toBe(false);
    });
    expect(actions.send).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  },
);

it.each([409, 500, 202, 'network'] as const)(
  'keeps a coding draft and shows the send error for %s, then clears it on acknowledgement',
  async (failure) => {
    const api = loopApi(facts(), false);
    const refusal =
      failure === 'network'
        ? workbenchWords['workbench.trouble.offline']
        : 'The coding request could not start';
    const send = vi.fn(async () => {
      if (failure === 'network') throw new Error('connection lost');
      return Response.json({ error: refusal }, { status: failure });
    });
    const fetch = vi.fn(async (path: string, init?: RequestInit) =>
      path.endsWith('/send') && !send.mock.calls.length ? send() : api.fetch(path, init),
    );
    window.history.replaceState(null, '', '#/work');
    render(
      <LoopLocale>
        <StudioApp
          token="test"
          fetch={fetch as typeof globalThis.fetch}
          dark={false}
          onDark={() => {}}
        />
      </LoopLocale>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Choose C-001 / }));
    fireEvent.click(screen.getByRole('button', { name: en['studio.work.compose'] }));
    const box = screen.getByRole('textbox', { name: en['studio.work.message'] });
    const button = screen.getByRole('button', { name: en['studio.work.send'] });
    fireEvent.change(box, { target: { value: 'Build Notes' } });
    await act(async () => fireEvent.click(button));
    expect(send).toHaveBeenCalledTimes(1);
    expect(box).toHaveProperty('value', 'Build Notes');
    expect(button).toHaveProperty('disabled', false);
    expect(screen.queryByRole('button', { name: en['studio.work.sent'] })).toBeNull();
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes(refusal))).toBe(
      true,
    );

    await act(async () => fireEvent.click(button));
    expect(screen.getByRole('button', { name: en['studio.work.sent'] })).toBeTruthy();
    expect(box).toHaveProperty('value', '');
    expect(api.chats.size).toBe(1);
    expect(api.chats.values().next().value?.messages[0]?.text).toBe('Build Notes');
  },
);

it('blocks a selected served coding chat when its approval becomes stale', async () => {
  const state = facts();
  const api = loopApi(state);
  window.history.replaceState(null, '', '#/work');
  render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={api.fetch as typeof globalThis.fetch}
        every={25}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
  fireEvent.click(screen.getByRole('button', { name: en['studio.work.compose'] }));
  fireEvent.change(screen.getByRole('textbox', { name: en['studio.work.message'] }), {
    target: { value: 'Build Notes' },
  });
  fireEvent.click(screen.getByRole('button', { name: en['studio.work.send'] }));
  const box = await screen.findByRole('textbox', { name: /About: Work.*C-001/ });
  fireEvent.change(box, { target: { value: 'Follow up on Notes' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() =>
    expect(api.fetch.mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(2),
  );
  fireEvent.change(box, { target: { value: 'Old request' } });
  fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-002 / }));
  await waitFor(() => expect(screen.queryByDisplayValue('Old request')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: /About: Work.*C-001/ })).toHaveProperty('value', ''),
  );
  const restoredBox = screen.getByRole('textbox', { name: /About: Work.*C-001/ });
  if (state.versions?.[0]) delete state.versions[0].approved;
  await waitFor(() => expect(restoredBox).toHaveProperty('disabled', true));
  const before = api.fetch.mock.calls.filter(([path]) => path.endsWith('/send')).length;
  fireEvent.keyDown(restoredBox, { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.getAllByText(en['studio.work.reason.unapproved']).length).toBeGreaterThan(0);
  expect(api.fetch.mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(before);
});
