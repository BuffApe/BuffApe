import type { NewChat } from '@buffcore/contracts/workbench';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import en from '../studio/i18n/work.en.ts';
import { studioActions } from './actions.ts';
import { useChatTarget } from './chat-target.ts';
import { StudioPages } from './pages.tsx';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';
import { codingPrerequisite } from './work.ts';

it.each(['fingerprint', 'commit', 'missing-fingerprint'])(
  'keeps an approval with a mismatched %s out of Ready',
  (kind) => {
    const state = loopFacts();
    const record = state.versions?.[0];
    const signature = record?.approved?.approval.signatures[0];
    const current = record?.versions.at(-1);
    if (!signature || !current) throw new Error('fixture');
    if (kind === 'fingerprint') signature.fingerprint = 'another:artifact:design';
    if (kind === 'commit') signature.commit = 'b'.repeat(40);
    if (kind === 'missing-fingerprint') current.report = '';
    render(
      <LoopLocale>
        <StudioPages state={state} page="work" actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
    expect(screen.queryByText(en['studio.work.status.ready'])).toBeNull();
    expect(screen.getByRole('button', { name: en['studio.work.compose'] })).toHaveProperty(
      'disabled',
      true,
    );
  },
);

it('rejects the old A request after selection moves A to B to A', async () => {
  const state = loopFacts();
  const actions = studioActions(vi.fn());
  let resolve!: (value: Awaited<ReturnType<typeof actions.newChat>>) => void;
  actions.newChat = vi.fn(
    () =>
      new Promise<Awaited<ReturnType<typeof actions.newChat>>>((done) => {
        resolve = done;
      }),
  );
  actions.send = vi.fn();
  const select = vi.fn();
  const generation = { current: 0 };
  let send!: ReturnType<typeof useChatTarget>;
  function Harness() {
    send = useChatTarget(state, actions, select, generation);
    return null;
  }
  const ui = render(<Harness />);
  const body: NewChat = { page: 'work', work: 'coding', change: 'C-001' };
  let pending!: Promise<boolean>;
  act(() => {
    pending = send(body, 'Old A');
  });
  generation.current++;
  ui.rerender(<Harness />);
  generation.current++;
  ui.rerender(<Harness />);
  await act(async () => {
    resolve({ ...body, id: 'old-A', title: 'work', state: 'idle', agent: 'codex', messages: [] });
    expect(await pending).toBe(false);
  });
  expect(actions.send).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();
});

it('keeps B selected when A’s pending send completes', async () => {
  const state = loopFacts();
  const first = state.plan?.changes[0];
  if (!first) throw new Error('fixture');
  state.plan?.changes.push({ ...first, id: 'C-002', title: 'Second' });
  const api = loopApi(state);
  let complete!: (value: Response) => void;
  const fetch = vi.fn((path: string, init?: RequestInit) =>
    path.endsWith('/send')
      ? new Promise<Response>((done) => {
          complete = done;
        })
      : api.fetch(path, init),
  );
  window.history.replaceState(null, '', '#/work');
  const ui = render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        every={100000}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
  fireEvent.click(screen.getByRole('button', { name: en['studio.work.compose'] }));
  fireEvent.change(screen.getByRole('textbox', { name: en['studio.work.message'] }), {
    target: { value: 'Build A' },
  });
  fireEvent.click(screen.getByRole('button', { name: en['studio.work.send'] }));
  await waitFor(() => expect(complete).toBeTypeOf('function'));
  fireEvent.click(screen.getByRole('button', { name: /^(?:Choose|Elegir) C-002 / }));
  await act(async () => {
    complete(Response.json({ ok: true }));
  });
  expect(ui.container.querySelector('[data-selected-change="C-002"]')).toBeTruthy();
  expect(
    screen.getByRole('button', { name: /^(?:Choose|Elegir) C-002 / }).getAttribute('aria-pressed'),
  ).toBe('true');
  expect(screen.queryByRole('textbox', { name: /About: Work.*C-001/ })).toBeNull();
});

it('keeps Run both anyway behind the current prototype approval', () => {
  const state = loopFacts();
  const first = state.plan?.changes[0];
  if (!first || !state.work) throw new Error('fixture');
  state.plan?.changes.push({ ...first, id: 'C-002', title: 'Second' });
  state.work.clashes = [{ a: 'C-001', b: 'C-002', shared: ['notes'] }];
  const onStep = vi.fn();
  render(
    <LoopLocale>
      <StudioPages state={state} page="work" actions={studioActions(vi.fn())} onStep={onStep} />
    </LoopLocale>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Run both anyway' }));
  expect(screen.queryByText(en['studio.work.composer'])).toBeNull();
  expect(screen.getByRole('button', { name: en['studio.work.compose'] })).toHaveProperty(
    'disabled',
    true,
  );
  expect(screen.getByText(en['studio.work.reason.missing'])).toBeTruthy();
  expect(onStep).not.toHaveBeenCalled();
});

it('keeps a Work side message in its own loop chat and still starts the coding chat with its change', async () => {
  const api = loopApi(loopFacts());
  window.history.replaceState(null, '', '#/work');
  render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={api.fetch as typeof globalThis.fetch}
        every={100000}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^(?:Choose|Elegir) C-001 / }));
  const box = await screen.findByRole('textbox', { name: /About: Work/ });
  fireEvent.change(box, { target: { value: 'Side question' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await waitFor(() =>
    expect(api.fetch.mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(1),
  );
  fireEvent.click(screen.getByRole('button', { name: en['studio.work.compose'] }));
  fireEvent.change(screen.getByRole('textbox', { name: en['studio.work.message'] }), {
    target: { value: 'Build Notes now' },
  });
  fireEvent.click(screen.getByRole('button', { name: en['studio.work.send'] }));
  await waitFor(() =>
    expect(api.fetch.mock.calls.filter(([path]) => path.endsWith('/send'))).toHaveLength(2),
  );
  const chats = [...api.chats.values()];
  expect(chats).toHaveLength(2);
  const side = chats.find((chat) => chat.messages.some((m) => m.text === 'Side question'));
  const coding = chats.find((chat) => chat.messages.some((m) => m.text === 'Build Notes now'));
  expect(side?.work).toBe('loop');
  expect(side?.change).toBeUndefined();
  expect(coding).toMatchObject({ work: 'coding', change: 'C-001', page: 'work' });
  expect(coding?.id).not.toBe(side?.id);
});

it('opens the composer for Run both anyway when the second change is approved', () => {
  const state = loopFacts();
  const first = state.plan?.changes[0];
  const record = state.versions?.[0];
  if (!first || !state.work || !record?.approved) throw new Error('fixture');
  state.plan?.changes.push({ ...first, id: 'C-002', title: 'Second' });
  state.versions?.push({ ...structuredClone(record), change: 'C-002' });
  state.work.clashes = [{ a: 'C-001', b: 'C-002', shared: ['notes'] }];
  render(
    <LoopLocale>
      <StudioPages state={state} page="work" actions={studioActions(vi.fn())} onStep={vi.fn()} />
    </LoopLocale>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Run both anyway' }));
  expect(screen.getByText(en['studio.work.composer'])).toBeTruthy();
  expect(screen.getByRole('textbox', { name: en['studio.work.message'] })).toBeTruthy();
  expect(screen.getByText(en['studio.work.status.ready'])).toBeTruthy();
});

it('treats an approved version with an empty design as ready, and never an unsigned one', () => {
  const state = loopFacts();
  const record = state.versions?.[0];
  const current = record?.versions.at(-1);
  const signature = record?.approved?.approval.signatures[0];
  if (!current || !signature) throw new Error('fixture');
  current.design = '';
  expect(codingPrerequisite(state, 'C-001').status).toBe('unapproved');
  signature.fingerprint = 'report:data:';
  expect(codingPrerequisite(state, 'C-001').status).toBe('ready');
  signature.fingerprint = 'report:data:other';
  expect(codingPrerequisite(state, 'C-001').status).toBe('unapproved');
});
