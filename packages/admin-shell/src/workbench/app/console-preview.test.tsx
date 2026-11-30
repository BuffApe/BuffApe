import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCENE_STATUS } from '../../prototype/scene-status.ts';
import { AppUrl } from '../studio/frame/RealApp.tsx';
import { studioActions } from './actions.ts';
import { protoSample } from './prototype.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

const consoleKey = 'team / café?view=all&sort=↓';
function facts() {
  const state = loopFacts();
  state.stack.admin = 'https://console.example.test/';

  return state;
}
function listedScenes(
  consoleScene = true,
): import('@buffcore/contracts/workbench').PrototypeSceneMetadata[] {
  return [
    { key: 'app-first', title: 'First app screen', surface: 'app' },
    ...(consoleScene
      ? [{ key: consoleKey, title: 'Team console', surface: 'admin' as const }]
      : []),
    { key: 'selected-app', title: 'Selected app screen', surface: 'app' },
    ...(consoleScene
      ? [{ key: 'later-console', title: 'Later console', surface: 'admin' as const }]
      : []),
  ];
}

async function draw(consoleScene = true) {
  const state = facts();
  const read = vi.fn().mockResolvedValue({ ok: true, scenes: listedScenes(consoleScene) });
  const actions = studioActions(vi.fn(), read);
  const result = render(
    <LoopLocale>
      <AppUrl url="https://app.example.test">
        <ServedPrototype state={state} actions={actions} />
      </AppUrl>
    </LoopLocale>,
  );
  await act(async () => {});
  return { ...result, read, state, actions };
}
function consoleFrame() {
  const iframe = document.querySelector<HTMLIFrameElement>('iframe[data-frame="admin"]');
  if (!iframe) throw new Error('No console frame');
  return iframe;
}
function consolePanel() {
  const panel = screen.getByRole('heading', { name: 'The console' }).closest('section');
  if (!panel) throw new Error('No console panel');
  return within(panel);
}
function notify(iframe: HTMLIFrameElement, status = 'ready', overrides: MessageEventInit = {}) {
  fireEvent(
    window,
    new MessageEvent('message', {
      data: { type: SCENE_STATUS, key: consoleKey, status },
      origin: new URL(iframe.src).origin,
      source: iframe.contentWindow,
      ...overrides,
    }),
  );
}

beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('maps the first scene of each surface, keeps an explicit app choice and omits console only when absent', () => {
  expect(protoSample(facts(), 'C-001', {}, listedScenes()).proto.scenes).toMatchObject({
    app: 'app-first',
    console: consoleKey,
  });
  expect(
    protoSample(facts(), 'C-001', { screen: 'selected-app' }, listedScenes()).proto.scenes.app,
  ).toBe('selected-app');
  expect(protoSample(facts(), 'C-001', {}, listedScenes(false)).proto.scenes.console).toBe('');
});

describe('the real console through ServedPrototype', () => {
  it('withdraws the viewer when rendered content becomes pending or fails', async () => {
    await draw();
    const iframe = consoleFrame();
    notify(iframe);
    expect(screen.getByRole('button', { name: 'Open console viewer' })).toBeTruthy();
    notify(iframe, 'loading');
    expect(
      screen.getAllByRole('status').find((element) => /console/i.test(element.textContent ?? ''))
        ?.textContent,
    ).toBe('Loading the console preview');
    expect(screen.queryByRole('button', { name: 'Open console viewer' })).toBeNull();
    notify(iframe, 'failed');
    expect(consolePanel().getByRole('alert').textContent).toBe(
      'Console preview could not be reached',
    );
    expect(screen.queryByRole('button', { name: 'Open console viewer' })).toBeNull();
  });

  it('loads the project console server and opens the exact encoded scene in its viewer', async () => {
    await draw();
    const iframe = consoleFrame();
    expect(iframe.src).toBe(
      `https://console.example.test/_scene?${new URLSearchParams({ key: consoleKey, theme: '', mode: 'light', locale: 'en' })}`,
    );
    expect(
      screen.getAllByRole('status').find((element) => /console/i.test(element.textContent ?? ''))
        ?.textContent,
    ).toBe('Loading the console preview');
    notify(iframe);
    expect(
      screen.getAllByRole('status').find((element) => /console/i.test(element.textContent ?? ''))
        ?.textContent,
    ).toBe('Console preview ready');
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    fireEvent.click(screen.getByRole('button', { name: 'Open console viewer' }));
    expect(open).toHaveBeenCalledWith(
      `https://console.example.test/prototype?${new URLSearchParams({ scene: consoleKey })}`,
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('rejects a stale key reported by the console and recovers only after a matching rendered scene', async () => {
    await draw();
    notify(consoleFrame(), 'missing');
    expect(consolePanel().getByRole('alert').textContent).toBe(
      'Console preview could not be reached',
    );
    expect(screen.queryByRole('button', { name: 'Open console viewer' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      screen.getAllByRole('status').find((element) => /console/i.test(element.textContent ?? ''))
        ?.textContent,
    ).toBe('Loading the console preview');
    await act(async () => {});
    notify(consoleFrame());
    expect(
      screen.getAllByRole('status').find((element) => /console/i.test(element.textContent ?? ''))
        ?.textContent,
    ).toBe('Console preview ready');
  });

  it('shows missing only for a project without console scenes', async () => {
    await draw(false);
    fireEvent.click(screen.getByRole('tab', { name: 'The console' }));
    expect(
      screen.getAllByRole('status').find((element) => /console/i.test(element.textContent ?? ''))
        ?.textContent,
    ).toBe('No console scene yet');
    expect(document.querySelector('iframe[data-frame="admin"]')).toBeNull();
  });

  it('ignores another origin, window or scene key and times out without a real render signal', async () => {
    vi.useFakeTimers();
    await draw();
    const iframe = consoleFrame();
    notify(iframe, 'ready', { origin: 'https://other.example.test' });
    notify(iframe, 'ready', { source: window });
    notify(iframe, 'ready', { data: { type: SCENE_STATUS, key: 'other', status: 'ready' } });
    expect(
      screen.getAllByRole('status').find((element) => /console/i.test(element.textContent ?? ''))
        ?.textContent,
    ).toBe('Loading the console preview');
    act(() => vi.advanceTimersByTime(15_000));
    expect(consolePanel().getByRole('alert').textContent).toBe(
      'Console preview could not be reached',
    );
    notify(iframe);
    expect(screen.queryByRole('button', { name: 'Open console viewer' })).toBeNull();
  });

  it('does not mistake an HTTP 200 error page with text for a rendered scene', async () => {
    vi.useFakeTimers();
    await draw();
    const iframe = consoleFrame();
    const doc = document.implementation.createHTMLDocument();
    Object.defineProperty(doc, 'URL', { value: iframe.src });
    doc.body.textContent = 'Unknown scene: this key no longer exists';
    Object.defineProperty(iframe, 'contentDocument', { value: doc });
    await act(async () => {
      fireEvent.load(iframe);
    });
    act(() => vi.advanceTimersByTime(15_000));
    expect(consolePanel().getByRole('alert').textContent).toBe(
      'Console preview could not be reached',
    );
    expect(screen.queryByRole('button', { name: 'Open console viewer' })).toBeNull();
  });
});

it.each(['missing', 'loading', 'unreachable', 'ready'])(
  'preserves the selected app frame across the served %s state',
  async (status) => {
    await draw(status !== 'missing');
    fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
    const context = screen.getByRole('group', { name: 'Screen and journey step' });
    fireEvent.click(within(context).getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Screen key' }), {
      target: { value: 'selected-app' },
    });
    fireEvent.click(within(context).getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Commenting' }));
    const selected = document.querySelector<HTMLIFrameElement>('iframe[data-frame="phone"]');
    if (status === 'unreachable') fireEvent.error(consoleFrame());
    if (status === 'ready') notify(consoleFrame());
    fireEvent.click(screen.getByRole('tab', { name: 'The console' }));
    fireEvent.click(screen.getByRole('tab', { name: 'The app' }));
    // This assertion alone fails on the old Canvas, which unmounts the selected app on focus.
    expect(document.querySelector('iframe[data-frame="phone"]')).toBe(selected);
    expect(selected?.src).toContain('key=selected-app');
  },
);
