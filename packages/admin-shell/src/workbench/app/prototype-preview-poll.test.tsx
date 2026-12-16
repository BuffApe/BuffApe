import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PrototypeTestChannel } from '../../../../app-shell/test/prototype-channel.ts';
import { StudioFrame } from '../studio/frame/StudioFrame.tsx';
import { studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import type { SnapshotReply } from './prototype-snapshot.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { openPrototypeDetails } from './test/prototype-details.ts';
import { FIRST_READ_MS } from './usePrototypeSnapshot.ts';

const app = 'https://app.example.test';
const journey = { key: 'write', title: 'Write a note', steps: 2 };

function frame() {
  const node = document.querySelector<HTMLIFrameElement>('[data-prototype-home]');
  if (!node?.contentWindow) throw new Error('Expected the prototype iframe');
  return node;
}

function address(node = frame()) {
  return new URL(node.src);
}

function answer() {
  const node = frame();
  const source = node.contentWindow;
  if (!source) throw new Error('Expected an iframe window');
  const channel = new PrototypeTestChannel();
  const navigation = address(node).searchParams.get('apeNav');
  const request = vi.spyOn(source, 'postMessage').mockImplementation(() => {});
  act(() =>
    window.dispatchEvent(
      new MessageEvent('message', {
        source,
        origin: address(node).origin,
        ports: [channel.port2 as unknown as MessagePort],
        data: JSON.stringify({
          type: 'ape:prototype:hello',
          version: 2,
          navigation,
          hello: 'a'.repeat(32),
        }),
      }),
    ),
  );
  const { document } = JSON.parse(request.mock.lastCall?.[0]);
  const send = (payload: object) =>
    channel.port1.postMessage(
      JSON.stringify({
        version: 2,
        navigation,
        document,
        ...payload,
      }),
    );
  act(() => {
    send({ type: 'ape:prototype:player' });
    send({ type: 'ape:prototype:reply', journeys: [journey], preview: ['full', 'empty'] });
    send({ type: 'ape:prototype:heartbeat', counter: 1 });
  });
  return channel;
}

/** What the studio told the running app on its private port, in order. */
function shows(channel: PrototypeTestChannel) {
  return channel.port2.postMessage.mock.calls
    .map(([data]) => JSON.parse(String(data)))
    .filter((message) => message.type === 'ape:prototype:show')
    .map(({ journey, step, data }) => ({ journey, step, data }));
}

function fixture() {
  const state = loopFacts();
  state.appUrl = 'https://preview.example.test';
  state.stack = {
    ...state.stack,
    app,
    state: 'running',
    answers: { app: true, admin: true, api: true },
  };
  if (state.versions?.[0]?.approved) state.versions[0].approved.version = 1;
  const actions = studioActions(vi.fn(async () => ({})));
  actions.prototypeHome = async () => true;
  actions.approvePrototype = vi.fn(async () => ({}));
  actions.go = vi.fn();
  function draw(facts = state, locale = 'en', played?: { journey: string; onPlayed: () => void }) {
    return (
      <LoopLocale locale={locale}>
        <StudioFrame
          page="prototype"
          layout="narrow"
          product={{ ...facts.product, agent: { name: 'Agent', line: '' } }}
          level="guide"
          rail={{ form: 'places' }}
          dark={false}
          agent={{ name: 'Agent', about: '', messages: [] }}
        >
          <ServedPrototype state={facts} actions={actions} {...played} />
        </StudioFrame>
      </LoopLocale>
    );
  }
  return { state, actions, draw };
}

function playStepTwo(channel = answer()) {
  const loaded = frame();
  fireEvent.click(screen.getByRole('button', { name: 'Journeys' }));
  fireEvent.click(screen.getByText(journey.title));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  // Each choice is a message to the running app: the same document, no reload, no loading text.
  expect(frame()).toBe(loaded);
  expect(screen.queryByText('Loading your app…')).toBeNull();
  expect(shows(channel).slice(-2)).toEqual([
    { journey: 'write', step: 0, data: undefined },
    { journey: 'write', step: 1, data: undefined },
  ]);
  return frame();
}

afterEach(() => vi.useRealTimers());

function pages(f: ReturnType<typeof fixture>, page: 'journeys' | 'prototype' | 'brief') {
  return (
    <LoopLocale>
      <StudioFrame
        page={page}
        layout="narrow"
        product={{ ...f.state.product, agent: { name: 'Agent', line: '' } }}
        level="guide"
        rail={{ form: 'places' }}
        dark={false}
        agent={{ name: 'Agent', about: '', messages: [] }}
      >
        <StudioPages state={f.state} page={page} actions={f.actions} />
      </StudioFrame>
    </LoopLocale>
  );
}

it('plays the journey Play picked on the Journeys page, at its first step', async () => {
  const f = fixture();
  const { rerender } = render(pages(f, 'journeys'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Play it' })[0] as HTMLElement);
  expect(f.actions.go).toHaveBeenCalledWith('prototype');
  rerender(pages(f, 'prototype'));
  await act(async () => {});
  answer();
  expect(screen.getByText('Step 1 of 2')).toBeTruthy();
});

it('forgets a Play request once the person leaves Prototype before it was played', async () => {
  const f = fixture();
  const { rerender } = render(pages(f, 'journeys'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Play it' })[0] as HTMLElement);
  rerender(pages(f, 'prototype'));
  await act(async () => {});
  rerender(pages(f, 'brief'));
  rerender(pages(f, 'prototype'));
  await act(async () => {});
  const channel = answer();
  expect(screen.queryByText(/^Step \d/)).toBeNull();
  expect(shows(channel)).toEqual([]);
});

it('opens with the journey Play asked for selected at its first step, once', async () => {
  const { state, draw } = fixture();
  const onPlayed = vi.fn();
  const { rerender } = render(draw(state, 'en', { journey: 'write', onPlayed }));
  await act(async () => {});
  const channel = answer();
  expect(screen.getByText('Step 1 of 2')).toBeTruthy();
  expect(onPlayed).toHaveBeenCalled();
  // A poll's render keeps the same request: it is not played again.
  rerender(
    draw({ ...state, stack: { ...state.stack, output: 'GET /' } }, 'en', {
      journey: 'write',
      onPlayed,
    }),
  );
  expect(shows(channel)).toEqual([{ journey: 'write', step: 0, data: undefined }]);
});

it('keeps the playing iframe, its navigation and its step through output, probe misses, and a hidden pane', async () => {
  vi.useFakeTimers();
  const { state, draw } = fixture();
  const { rerender } = render(draw());
  await act(async () => {});
  const playing = playStepTwo();
  const navigation = address(playing).searchParams.get('apeNav');
  const expectPlaying = () => {
    expect(frame()).toBe(playing);
    expect(address().searchParams.get('apeNav')).toBe(navigation);
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  };
  rerender(draw({ ...state, stack: { ...state.stack, output: 'GET /prototype' } }));
  expectPlaying();
  const missed = {
    ...state,
    appUrl: undefined,
    stack: {
      ...state.stack,
      state: 'starting' as const,
      answers: { app: false, admin: true, api: true },
      appRecent: true,
    },
  };
  rerender(draw(missed));
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expectPlaying();
  fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
  expect(playing.closest('[data-studio-pane="page"]')).toHaveProperty('hidden', true);
  rerender(draw({ ...missed, stack: { ...missed.stack, output: 'Another probe' } }));
  fireEvent.click(screen.getByRole('tab', { name: 'Page' }));
  expectPlaying();
  rerender(draw());
  expectPlaying();
});

it('lets the frame time out after a missed probe and opens a fresh frame when the server returns', async () => {
  vi.useFakeTimers();
  const { state, actions, draw } = fixture();
  const { rerender } = render(draw());
  await act(async () => {});
  const playing = playStepTwo();
  rerender(
    draw({
      ...state,
      appUrl: undefined,
      stack: { ...state.stack, answers: { app: false, admin: false, api: false } },
    }),
  );
  expect(frame()).toBe(playing);
  await act(async () => vi.advanceTimersByTimeAsync(10_001));
  expect(screen.getByText('Your app is not running')).toBeTruthy();
  expect(playing.isConnected).toBe(true);
  expect(playing.style.display).toBe('none');
  fireEvent.click(screen.getByRole('button', { name: 'Open Dev server' }));
  expect(actions.go).toHaveBeenCalledWith('dev');
  rerender(draw());
  expect(frame()).not.toBe(playing);
  expect(address().searchParams.get('journey')).toBe('write');
});

it('freshens the frame when the address, locale or mode changes', async () => {
  const { state, draw } = fixture();
  const { rerender } = render(draw());
  await act(async () => {});
  const channel = answer();
  const loaded = frame();
  fireEvent.click(screen.getByRole('button', { name: 'Journeys' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Sample data' }), {
    target: { value: 'empty' },
  });
  // A data choice is told too: the address and the document stay.
  expect(shows(channel)).toEqual([{ journey: undefined, step: undefined, data: 'empty' }]);
  expect(frame()).toBe(loaded);
  expect(address().searchParams.has('data')).toBe(false);
  const first = playStepTwo(channel);
  const moved = { ...state, appUrl: 'https://other.example.test' };
  rerender(draw(moved));
  const second = frame();
  expect(second).not.toBe(first);
  expect(address().origin).toBe(moved.appUrl);
  rerender(draw(moved, 'es'));
  const third = frame();
  expect(third).not.toBe(second);
  expect(address().searchParams.get('locale')).toBe('es');
  document.documentElement.dataset.mode = 'dark';
  try {
    rerender(draw(moved, 'es'));
    expect(frame()).not.toBe(third);
    expect(address().searchParams.get('mode')).toBe('dark');
  } finally {
    delete document.documentElement.dataset.mode;
  }
  await act(async () => {});
});

it('keeps the preview while the home read is slow and when saved source cannot be read', async () => {
  vi.useFakeTimers();
  const { actions, draw } = fixture();
  actions.prototypeHome = () => new Promise(() => {});
  actions.snapshot = async (_body, signal) => {
    await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve()));
    return undefined;
  };
  render(draw());
  await act(async () => {});
  const playing = playStepTwo();
  openPrototypeDetails();
  const take = screen.getByRole('button', { name: 'Take snapshot' });
  const record = screen.getByRole('button', { name: 'Record version' });
  const approve = () =>
    within(screen.getByRole('region', { name: 'Versions and approval' })).getByRole('button', {
      name: /^Approve/,
    });
  for (const button of [take, record, approve()]) expect(button).toHaveProperty('disabled', true);
  await act(async () => vi.advanceTimersByTimeAsync(5001));
  answer();
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  // The first read of a change may take Git minutes: it is kept waiting, saying Checking, not failed.
  expect(frame()).toBe(playing);
  expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  expect(screen.getAllByText('Checking saved source…').length).toBeGreaterThan(0);
  expect(screen.queryByText('The saved source could not be read. Reload the page.')).toBeNull();
  for (const button of [take, record, approve()]) expect(button).toHaveProperty('disabled', true);
  expect(actions.approvePrototype).not.toHaveBeenCalled();
  // Past the first-read limit the page says the source was not read. The fixture app sent one
  // heartbeat, so the frame itself stops (10 s of silence, unrelated to the read): only the controls
  // and the sentence are asserted.
  await act(async () => vi.advanceTimersByTimeAsync(FIRST_READ_MS));
  expect(screen.getByText('The saved source has not been read for 3 minutes.')).toBeTruthy();
  expect(screen.getByText('The check status is unavailable.')).toBeTruthy();
  for (const button of [take, record, approve()]) expect(button).toHaveProperty('disabled', true);
  expect(actions.approvePrototype).not.toHaveBeenCalled();
});

it('does not restart a pending source recheck when only the stack output changes', async () => {
  const { state, actions, draw } = fixture();
  const reply: SnapshotReply = {
    status: 'passed',
    source: { change: 'C-001', checkout: 'fixture', commit: 'a'.repeat(40), dirty: false },
    recordable: true,
  };
  const recheck = Promise.withResolvers<SnapshotReply>();
  const snapshot = vi
    .fn()
    .mockResolvedValue(reply)
    .mockResolvedValueOnce(reply)
    .mockReturnValueOnce(recheck.promise);
  actions.snapshot = snapshot;
  actions.save = vi.fn(async () => ({ ok: false }));
  const { rerender } = render(draw());
  await act(async () => {});
  openPrototypeDetails();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Record version' })));
  expect(snapshot).toHaveBeenCalledTimes(2);
  rerender(draw({ ...state, stack: { ...state.stack, output: 'GET /' } }));
  await act(async () => recheck.resolve(reply));
  expect(actions.save).toHaveBeenCalledWith('prototype', undefined, undefined, 'C-001');
  expect(snapshot).toHaveBeenCalledTimes(2);
});
