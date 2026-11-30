import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PrototypeTestChannel } from '../../../../app-shell/test/prototype-channel.ts';
import { StudioFrame } from '../studio/frame/StudioFrame.tsx';
import { studioActions } from './actions.ts';
import type { SnapshotReply } from './prototype-snapshot.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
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
    send({ type: 'ape:prototype:reply', journeys: [journey], preview: ['full', 'empty'] });
    send({ type: 'ape:prototype:heartbeat', counter: 1 });
  });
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
  function draw(facts = state, locale = 'en') {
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
          <ServedPrototype state={facts} actions={actions} />
        </StudioFrame>
      </LoopLocale>
    );
  }
  return { state, actions, draw };
}

function playStepTwo() {
  answer();
  fireEvent.click(screen.getByRole('button', { name: 'Try a journey' }));
  fireEvent.click(screen.getByText(journey.title));
  answer();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  answer();
  expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  return frame();
}

afterEach(() => vi.useRealTimers());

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
    expect(address().searchParams.get('journey')).toBe('write');
    expect(address().searchParams.get('step')).toBe('1');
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
  answer();
  fireEvent.click(screen.getByRole('button', { name: 'Preview options' }));
  fireEvent.click(screen.getByRole('button', { name: 'Empty' }));
  expect(address().searchParams.get('data')).toBe('empty');
  const first = playStepTwo();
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
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Record version' })));
  expect(snapshot).toHaveBeenCalledTimes(2);
  rerender(draw({ ...state, stack: { ...state.stack, output: 'GET /' } }));
  await act(async () => recheck.resolve(reply));
  expect(actions.save).toHaveBeenCalledWith('prototype', undefined, undefined, 'C-001');
  expect(snapshot).toHaveBeenCalledTimes(2);
});
