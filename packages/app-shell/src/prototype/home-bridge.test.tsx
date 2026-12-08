import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createI18n } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '../../../cli/templates/example/apps/app/src/i18n/es.json' with { type: 'json' };
import en from '../../../cli/templates/product/apps/app/src/i18n/en.ts';
import { type State, seed, states } from '../../../cli/templates/product/prototype/seeds.ts';
import {
  type Action,
  reduce,
  type Screen,
} from '../../../cli/templates/product/prototype/store.ts';
import { blockStorage } from '../../test/blocked-storage.ts';
import { prototypeTestChannels } from '../../test/prototype-channel.ts';
import { configureThemes } from '../themes.ts';
import { PrototypeHomeRoute } from './home.tsx';
import {
  PROTOTYPE_REPLY,
  prototypeJourney,
  prototypeNavigation,
  prototypeStudioOrigin,
  readyMessage,
} from './home-bridge.ts';
import { prototypeInbox } from './home-challenge.ts';
import type { PrototypeJourney } from './home-types.ts';

/** The template's journeys, with its second journey's look in Spanish (the template is English only). */
const inSpanish = (list: readonly PrototypeJourney<State, Screen, Action>[]) =>
  list.map((j) =>
    j.key === 'j2'
      ? { ...j, steps: j.steps.map((s) => (s.look ? { ...s, look: { locale: 'es' } } : s)) }
      : j,
  );

const catalogs = [{ en, es }];
const documentNonce = '4a4b4c4d-1234-4abc-9abc-abcdefabcdef';
const journeysFile = pathToFileURL(
  resolve(import.meta.dirname, '../../../cli/templates/product/prototype/journeys.ts'),
).href;
const journeys = inSpanish(
  (
    (await import(journeysFile)) as {
      journeys: readonly PrototypeJourney<State, Screen, Action>[];
    }
  ).journeys,
);
const translator = createI18n({ catalogs, locale: 'en', pseudo: true });
beforeEach(() => prototypeTestChannels());
beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(() => {
  history.replaceState(null, '', '/');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  prototypeInbox();
});
function home(query: string, list = journeys, navigation = crypto.randomUUID()) {
  history.replaceState(null, '', `/prototype?embed=1&apeNav=${navigation}&${query}`);
  return render(
    <PrototypeHomeRoute
      product="Example"
      locales={['en', 'es']}
      catalogs={catalogs}
      states={states}
      journeys={list}
      start="home"
      seed={seed}
      reduce={reduce}
      embedded
      render={(page) => (
        <span data-testid="screen">
          {page.screen}:{page.signIn.error ?? ''}
        </span>
      )}
    />,
  );
}

describe('the existing template journeys in the shared runtime', () => {
  it('starts the requested journey, replays Next and hands over its last sample state', () => {
    home('journey=j1');
    expect(screen.getByTestId('screen').textContent).toBe('sign-in:');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('screen').textContent).toBe('sign-in:wrong-password');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('screen').textContent).toBe('home:');
    fireEvent.click(screen.getByRole('button', { name: 'Try it yourself' }));
    expect(screen.getByTestId('screen').textContent).toBe('home:');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });
  it.each(['', 'journey=', 'journey=unknown'])(
    '%s keeps the home usable and offers no player',
    (query) => {
      home(query);
      expect(screen.getByTestId('screen').textContent).toBe('home:');
      expect(screen.queryByTestId('prototype-player')).toBeNull();
    },
  );
  it('has no player for an absent or empty journey collection', () => {
    home('journey=j1', []);
    expect(screen.getByTestId('screen').textContent).toBe('home:');
    expect(prototypeJourney('?journey=j1', [{ key: 'j1', steps: [] }])).toBeUndefined();
  });
  it('applies the first step look before it paints', () => {
    home('journey=j2');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(document.documentElement.lang).toBe('es');
  });
});
describe('the app sends only public, bounded journey discovery to the configured studio', () => {
  it('a hello and private reply port keep an interactive home alive without storing its nonce across documents', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const postMessage = vi.fn();
    vi.stubGlobal('parent', { postMessage });
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', 'https://studio.example.test');
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const navigation = crypto.randomUUID();
    const mounted = home('journey=j1', journeys, navigation);
    const inbox = prototypeInbox();
    if (!inbox) throw new Error('No inbox');
    const sent = vi.mocked(inbox.port.postMessage);
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(JSON.parse(postMessage.mock.calls[0]?.[0]).type).toBe('ape:prototype:hello');
    act(() => vi.advanceTimersByTime(6_000));
    expect(sent).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: inbox.origin,
          source: window.parent,
          data: JSON.stringify({
            type: 'ape:prototype:discover',
            version: 2,
            navigation,
            hello: inbox.hello,
            document: documentNonce,
          }),
        }),
      );
      vi.advanceTimersByTime(100);
    });
    expect(sent).toHaveBeenCalledTimes(2);
    expect(JSON.parse(sent.mock.calls[0]?.[0]).type).toBe('ape:prototype:reply');
    expect(JSON.parse(sent.mock.calls[1]?.[0]).counter).toBe(1);
    act(() => vi.advanceTimersByTime(6_000));
    expect(sent.mock.calls.slice(1).map(([data]) => JSON.parse(data).counter)).toEqual([1, 2, 3]);
    expect(postMessage).toHaveBeenCalledTimes(1); // Window messages carry only hello; nonce replies/beats stay on the port.
    expect(window.name).not.toContain(documentNonce);
    expect(JSON.stringify(sessionStorage)).not.toContain(documentNonce);
    mounted.unmount();
    act(() => vi.advanceTimersByTime(12_000));
    expect(sent).toHaveBeenCalledTimes(4);
  });
  it('with every browser store blocked, the home still says hello, answers the discover and plays a journey', () => {
    const restore = blockStorage();
    try {
      vi.useFakeTimers();
      vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
      const postMessage = vi.fn();
      vi.stubGlobal('parent', { postMessage });
      vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', 'https://studio.example.test');
      const navigation = crypto.randomUUID();
      home('journey=j1', journeys, navigation);
      const inbox = prototypeInbox();
      if (!inbox) throw new Error('No inbox');
      expect(JSON.parse(postMessage.mock.calls[0]?.[0]).type).toBe('ape:prototype:hello');
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: inbox.origin,
            source: window.parent,
            data: JSON.stringify({
              type: 'ape:prototype:discover',
              version: 2,
              navigation,
              hello: inbox.hello,
              document: documentNonce,
            }),
          }),
        );
        vi.advanceTimersByTime(100);
      });
      expect(JSON.parse(vi.mocked(inbox.port.postMessage).mock.calls[0]?.[0]).type).toBe(
        'ape:prototype:reply',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByTestId('screen').textContent).toBe('sign-in:wrong-password');
    } finally {
      restore();
    }
  });
  it('a hidden pane answers discovery without paint; showing it sends a heartbeat immediately', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    let hidden = true;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    vi.stubGlobal('parent', { postMessage: vi.fn() });
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', 'https://studio.example.test');
    const navigation = crypto.randomUUID();
    home('journey=j1', journeys, navigation);
    const inbox = prototypeInbox();
    if (!inbox) throw new Error('No inbox');
    const sent = vi.mocked(inbox.port.postMessage);
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: inbox.origin,
          source: window.parent,
          data: JSON.stringify({
            type: 'ape:prototype:discover',
            version: 2,
            navigation,
            hello: inbox.hello,
            document: documentNonce,
          }),
        }),
      );
      vi.advanceTimersByTime(500);
    });
    expect(JSON.parse(sent.mock.calls[0]?.[0]).type).toBe('ape:prototype:reply');
    expect(sent).toHaveBeenCalledTimes(1);
    act(() => {
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(100);
    });
    expect(JSON.parse(sent.mock.calls[0]?.[0]).type).toBe('ape:prototype:reply');
    expect(JSON.parse(sent.mock.calls[1]?.[0]).counter).toBe(1);
  });
  it('retains a current hello challenge before React mounts, then replies on that document port', () => {
    vi.useFakeTimers();
    const postMessage = vi.fn();
    vi.stubGlobal('parent', { postMessage });
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', 'https://studio.example.test');
    const navigation = crypto.randomUUID();
    history.replaceState(null, '', `/prototype?embed=1&apeNav=${navigation}`);
    const inbox = prototypeInbox();
    if (!inbox) throw new Error('No inbox');
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: inbox.origin,
        source: window.parent,
        data: JSON.stringify({
          type: 'ape:prototype:discover',
          version: 2,
          navigation,
          hello: inbox.hello,
          document: documentNonce,
        }),
      }),
    );
    home('journey=j1', journeys, navigation);
    act(() => vi.advanceTimersByTime(100));
    expect(JSON.parse(vi.mocked(inbox.port.postMessage).mock.calls[0]?.[0]).document).toBe(
      documentNonce,
    );
  });
  it('has no hello or heartbeat for a missing studio setting, including a console fallback', () => {
    vi.useFakeTimers();
    const postMessage = vi.fn();
    vi.stubGlobal('parent', { postMessage });
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', '');
    vi.stubEnv('EXPO_PUBLIC_ADMIN_URL', 'https://console.example.test');
    home('journey=j1');
    act(() => vi.advanceTimersByTime(12_000));
    expect(postMessage).not.toHaveBeenCalled();
  });
  it('uses only the studio launch origin and never reads trust from the console or query', () => {
    expect(prototypeStudioOrigin('https://studio.example.test:8443')).toBe(
      'https://studio.example.test:8443',
    );
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', '');
    vi.stubEnv('EXPO_PUBLIC_ADMIN_URL', 'https://console.example.test');
    home('studioOrigin=https://attacker.example.test');
    expect(prototypeStudioOrigin()).toBeUndefined();
  });
  it.each([
    'http://127.0.0.1:8500/private/path',
    'https://studio.example/?x=y',
    'https://studio.example/#x',
    'https://u:p@studio.example',
  ])('sends no handshake for refused launch context %s', (value) => {
    vi.useFakeTimers();
    const postMessage = vi.fn();
    vi.stubGlobal('parent', { postMessage });
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', value);
    home('journey=j1');
    act(() => {
      window.dispatchEvent(new Event('load'));
      vi.advanceTimersByTime(100);
    });
    expect(postMessage).not.toHaveBeenCalled();
  });
  it.each([
    '',
    'javascript:x',
    'data:text/html,x',
    'http://127.0.0.1:8500/private/path',
    'https://studio.example.test/./',
    'https://studio.example.test/private/../',
    'https://studio.example.test/%2e',
    'https://studio.example.test/?',
    'https://studio.example.test/#',
    'https://u:p@studio.example.test',
    'https://studio.example.test/u%3ap%40host',
    'https://studio.example.test/?token=x',
    'https://studio.example.test/#x',
    ' https://studio.example.test',
    `https://studio.example.test/${String.fromCharCode(0)}`,
  ])('refuses %s', (url) => {
    expect(prototypeStudioOrigin(url)).toBeUndefined();
  });
  it('publishes the actual journey-file labels, with no records or action payloads', () => {
    const message = readyMessage(
      crypto.randomUUID(),
      journeys,
      (key, values) => translator.t('en', key, values),
      documentNonce,
    );
    expect(JSON.parse(message).journeys).toEqual(
      journeys.map((j) => ({
        key: j.key,
        title: translator.t('en', j.title),
        steps: j.steps.length,
      })),
    );
    expect(message).not.toContain('password');
    expect(readyMessage(crypto.randomUUID(), [], (key) => key, documentNonce)).toContain(
      '"journeys":[]',
    );
  });
  const many = (count: number, make: (index: number) => Record<string, unknown> = () => ({})) =>
    Array.from({ length: count }, (_, index) => ({
      key: `j-${index}`,
      title: `Journey ${index}`,
      steps: [1],
      ...make(index),
    }));
  const read = (list: ReturnType<typeof many>) =>
    JSON.parse(readyMessage(crypto.randomUUID(), list, (key) => key, documentNonce));
  it('sends 51 journeys, and 128 at the limit, with nothing left out', () => {
    expect(read(many(51)).journeys).toHaveLength(51);
    const full = read(many(128));
    expect(full.journeys).toHaveLength(128);
    expect(full).not.toHaveProperty('cut');
    expect(full).not.toHaveProperty('left');
  });
  it('names the journeys past the limit and sends the first 128', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reply = read(many(129));
    expect(reply.journeys).toHaveLength(128);
    expect(reply.cut).toBe(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 past the studio'));
    warn.mockRestore();
  });
  it('warns, in development, of what an older studio will not play', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    read(many(33));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('33 journeys (an older studio shows up to 32)'),
    );
    warn.mockClear();
    read(
      many(3, (n) => ({ title: 'T'.repeat(240), key: `${n}`.padEnd(80, 'k'), role: 'R' })).concat(
        many(60, (n) => ({ key: `long-${n}`, title: 'T'.repeat(240) })),
      ),
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('older studio reads up to 16,384'));
    warn.mockClear();
    read([...many(1), { key: 'bad key', title: 'x', steps: [1] }]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('the left and cut fields'));
    warn.mockClear();
    read(many(5));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it('leaves out one bad journey, says why, and keeps the others', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reply = read([
      ...many(2),
      { key: 'bad key', title: 'x', steps: [1] },
      { key: 'j-0', title: 'again', steps: [1] },
      { key: 'long', title: 'x'.repeat(241), steps: [1] },
      { key: 'blank', title: ' ', steps: [1] },
      { key: 'huge', title: 'Huge', steps: Array.from({ length: 1001 }, () => 1) },
    ]);
    expect(reply.journeys.map((entry: { key: string }) => entry.key)).toEqual(['j-0', 'j-1']);
    expect(reply.left).toEqual([
      { reason: 'key' },
      { reason: 'duplicate', key: 'j-0' },
      { reason: 'title', key: 'long' },
      { reason: 'title', key: 'blank' },
      { reason: 'steps', key: 'huge' },
    ]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("journey 'huge' (steps)"));
    warn.mockRestore();
  });
  it('keeps a heavy reply under the studio limit: 8 long journeys with 1000 steps, and 128 widest', () => {
    const heavy = many(8, () => ({
      title: 'T'.repeat(240),
      steps: Array.from({ length: 1000 }, () => 1),
    }));
    expect(
      readyMessage(crypto.randomUUID(), heavy, (key) => key, documentNonce).length,
    ).toBeLessThan(4_000);
    const widest = many(128, (index) => ({
      key: `${index}`.padEnd(80, 'k'),
      title: 'T'.repeat(240),
      role: 'R'.repeat(200),
    }));
    const caption = { key: 'j-0', step: 0, text: 'C'.repeat(480) };
    const message = readyMessage(
      crypto.randomUUID(),
      widest,
      (key) => key,
      documentNonce,
      ['full', 'empty', 'loading', 'error'],
      caption,
    );
    expect(message.length).toBeGreaterThan(55_000);
    expect(message.length).toBeLessThanOrEqual(PROTOTYPE_REPLY);
  });
  it('validates navigation ids independently of the journey key', () => {
    expect(prototypeNavigation('?apeNav=old')).toBeUndefined();
    const id = crypto.randomUUID();
    expect(prototypeNavigation(`?apeNav=${id}`)).toBe(id);
  });
  it('accepts a bounded step only for the studio preview launch', () => {
    const path = `?apeNav=${crypto.randomUUID()}&journey=j1`;
    const launch = `${path}&embed=1&studioPreview=1`;
    expect(prototypeJourney(`${path}&step=1`, journeys)).toEqual({ key: 'j1', step: 0 });
    expect(prototypeJourney(`${launch}&step=1`, journeys)).toEqual({ key: 'j1', step: 1 });
    for (const bad of ['-1', '1.5', '999', '1000', 'x']) {
      expect(prototypeJourney(`${launch}&step=${bad}`, journeys)).toEqual({ key: 'j1', step: 0 });
    }
    expect(prototypeJourney(launch.replace('j1', 'unknown'), journeys)).toBeUndefined();
  });
  it('advertises only the requested data choices and translated journey role', () => {
    const [journey] = journeys;
    if (!journey) throw new Error('No journey in the fixture');
    const withRole = [{ ...journey, role: 'prototype.role.member' }];
    const t = (key: string) => (key === 'prototype.role.member' ? 'Member' : key);
    const previous = JSON.parse(
      readyMessage(crypto.randomUUID(), withRole, t, documentNonce) ?? '{}',
    );
    expect(previous).not.toHaveProperty('preview');
    expect(previous.journeys[0]).not.toHaveProperty('role');
    const preview = JSON.parse(
      readyMessage(crypto.randomUUID(), withRole, t, documentNonce, ['full']) ?? '{}',
    );
    expect(preview.preview).toEqual(['full']);
    expect(preview.journeys[0].role).toBe('Member');
  });
});
