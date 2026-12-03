import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PrototypeTestChannel } from '../../../../../app-shell/test/prototype-channel.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { PrototypeApp, type PrototypeAppProps } from './PrototypeApp.tsx';

const origin = 'https://app.example.test';
const write = { key: 'write', title: 'Write a note', steps: 2 };
const share = { key: 'share', title: 'Share a note', steps: 3 };

afterEach(() => vi.restoreAllMocks());

/** One document of the framed app: its hello, its player note (unless an older app), reply and beat. */
function hello(frame: HTMLIFrameElement, player = true) {
  if (!frame.contentWindow) throw new Error('No frame window');
  const windowPost = vi.mocked(frame.contentWindow.postMessage);
  const channel = new PrototypeTestChannel();
  const navigation = new URL(frame.src).searchParams.get('apeNav');
  act(() =>
    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: frame.contentWindow,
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
  const document_ = JSON.parse(String(windowPost.mock.lastCall?.[0])).document;
  const post = (message: object) =>
    act(() =>
      channel.port1.postMessage(
        JSON.stringify({ version: 2, navigation, document: document_, ...message }),
      ),
    );
  const reply = (patch: object = {}) =>
    post({
      type: 'ape:prototype:reply',
      journeys: [write, share],
      preview: ['full', 'empty'],
      ...patch,
    });
  if (player) post({ type: 'ape:prototype:player' });
  reply();
  post({ type: 'ape:prototype:heartbeat', counter: 1 });
  const shows = () =>
    channel.port2.postMessage.mock.calls
      .map(([data]) => JSON.parse(String(data)))
      .filter((message) => message.type === 'ape:prototype:show');
  return { channel, navigation, document: document_, reply, shows };
}

/** The studio's preview with a running app that has said hello and listed its journeys. */
function preview(patch: Partial<PrototypeAppProps> = {}, player = true) {
  render(
    <LoopLocale>
      <PrototypeApp
        url={origin}
        running
        source="present"
        product="Notes"
        {...patch}
        preview={{ roles: [] }}
      />
    </LoopLocale>,
  );
  const frame = current();
  if (!frame.contentWindow) throw new Error('No frame window');
  return {
    frame,
    windowPost: vi.mocked(frame.contentWindow.postMessage),
    ...hello(frame, player),
  };
}

function current() {
  const frame = document.querySelector<HTMLIFrameElement>('iframe[data-prototype-home]');
  if (!frame?.contentWindow) throw new Error('No frame');
  if (!vi.isMockFunction(frame.contentWindow.postMessage))
    vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation(() => {});
  return frame;
}

it('Next tells the running app the step: no reload, no loading text, the same document', () => {
  const f = preview();
  fireEvent.click(screen.getByRole('button', { name: /Try a journey/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Write a note$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  expect(document.querySelector('iframe[data-prototype-home]')).toBe(f.frame);
  expect(f.frame.src).not.toContain('step=');
  expect(new URL(f.frame.src).searchParams.get('apeNav')).toBe(f.navigation);
  expect(screen.queryByText('Loading your app…')).toBeNull();
  expect(f.shows()).toEqual([
    {
      type: 'ape:prototype:show',
      version: 2,
      navigation: f.navigation,
      document: f.document,
      journey: 'write',
      step: 0,
    },
    {
      type: 'ape:prototype:show',
      version: 2,
      navigation: f.navigation,
      document: f.document,
      journey: 'write',
      step: 1,
    },
  ]);
  // Nothing went as a window message: the only one is the discover challenge, to the app's origin.
  expect(
    f.windowPost.mock.calls.map(([data, target]) => [JSON.parse(String(data)).type, target]),
  ).toEqual([['ape:prototype:discover', origin]]);
});

it("takes a later reply's step caption, and nothing else from it", () => {
  const f = preview();
  fireEvent.click(screen.getByRole('button', { name: /Try a journey/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Write a note$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  f.reply({ stepCaption: { key: 'write', step: 1, text: 'Write the title.' } });
  expect(screen.getByText('Write the title.')).toBeTruthy();
  // A later reply cannot move the studio's step, change its journeys or show another step's words.
  f.reply({
    journeys: [{ key: 'other', title: 'Another journey', steps: 9 }],
    stepCaption: { key: 'other', step: 4, text: 'Somewhere else.' },
  });
  expect(screen.getByText('Step 2 of 2')).toBeTruthy();
  expect(screen.queryByText('Somewhere else.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByText('Step 1 of 2')).toBeTruthy();
  expect(f.shows().at(-1)).toMatchObject({ journey: 'write', step: 0 });
  expect(document.querySelector('iframe[data-prototype-home]')).toBe(f.frame);
});

it('Play from the Journeys page opens that journey at step 1, by key or by its planned name', () => {
  const played = vi.fn();
  const f = preview({ play: { id: 'J2', name: 'Share a note' }, onPlayed: played });
  expect(screen.getByText('Step 1 of 3')).toBeTruthy();
  expect(f.shows()).toEqual([expect.objectContaining({ journey: 'share', step: 0 })]);
  expect(played).toHaveBeenCalled();
  expect(document.querySelector('iframe[data-prototype-home]')).toBe(f.frame);
});

it('forgets a Play request for a journey the app does not have', () => {
  const played = vi.fn();
  const f = preview({ play: { id: 'missing', name: 'Not in the app' }, onPlayed: played });
  expect(played).toHaveBeenCalled();
  expect(f.shows()).toEqual([]);
  expect(screen.queryByText(/^Step \d/)).toBeNull();
});

it('sends the current choice again when the app says hello again on the same frame', () => {
  const f = preview();
  fireEvent.click(screen.getByRole('button', { name: /Try a journey/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Write a note$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  // The app reloads itself (an edit): its new document starts from the address, at no step.
  const again = hello(f.frame);
  expect(again.document).not.toBe(f.document);
  expect(again.shows()).toEqual([
    expect.objectContaining({ document: again.document, journey: 'write', step: 1 }),
  ]);
  expect(screen.getByText('Step 2 of 2')).toBeTruthy();
});

it('keeps a choice made while the port is stale and sends it on the next hello', () => {
  const f = preview();
  fireEvent.click(screen.getByRole('button', { name: /Try a journey/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Write a note$/ }));
  // The document went away (its port closed) before the studio heard of a new one.
  f.channel.port1.close();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(document.querySelector('iframe[data-prototype-home]')).toBe(f.frame);
  const again = hello(f.frame);
  expect(again.shows()).toEqual([expect.objectContaining({ journey: 'write', step: 1 })]);
});

it('reloads at each step for an app that does not play show messages (an older app)', () => {
  const f = preview({}, false);
  fireEvent.click(screen.getByRole('button', { name: /Try a journey/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Write a note$/ }));
  expect(f.shows()).toEqual([]);
  const loaded = new URL(current().src).searchParams;
  expect(loaded.get('apeNav')).not.toBe(f.navigation);
  expect(loaded.get('journey')).toBe('write');
  hello(current(), false);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  const stepped = new URL(current().src).searchParams;
  expect(stepped.get('apeNav')).not.toBe(loaded.get('apeNav'));
  expect(stepped.get('step')).toBe('1');
});
