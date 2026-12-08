import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { themes } from '@buffcore/tokens';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '../../../cli/templates/example/apps/app/src/i18n/es.json' with { type: 'json' };
import en from '../../../cli/templates/product/apps/app/src/i18n/en.ts';
import { type State, seed, states } from '../../../cli/templates/product/prototype/seeds.ts';
import {
  type Action,
  reduce,
  type Screen,
} from '../../../cli/templates/product/prototype/store.ts';
import { type PrototypeTestPort, prototypeTestChannels } from '../../test/prototype-channel.ts';
import { configureThemes } from '../themes.ts';
import { PrototypeHomeRoute } from './home.tsx';
import { prototypeInbox } from './home-challenge.ts';
import { prototypeShow } from './home-show.ts';
import type { PrototypeJourney } from './home-types.ts';

/** The template's journeys, with its second journey's look in Spanish (the template is English only). */
const inSpanish = (list: readonly PrototypeJourney<State, Screen, Action>[]) =>
  list.map((j) =>
    j.key === 'j2'
      ? { ...j, steps: j.steps.map((s) => (s.look ? { ...s, look: { locale: 'es' } } : s)) }
      : j,
  );

const nonce = '4a4b4c4d-1234-4abc-9abc-abcdefabcdef';
const origin = 'https://studio.example.test';
const { journeys: template } = (await import(
  pathToFileURL(
    resolve(import.meta.dirname, '../../../cli/templates/product/prototype/journeys.ts'),
  ).href
)) as { journeys: readonly PrototypeJourney<State, Screen, Action>[] };
const journeys = inSpanish(template);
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

const show = (navigation: string, patch: object = {}) =>
  JSON.stringify({ type: 'ape:prototype:show', version: 2, navigation, document: nonce, ...patch });

describe('the show message is read strictly', () => {
  const navigation = crypto.randomUUID();
  const expected = { navigation, nonce };
  it('takes a journey at a step, a data state, or neither', () => {
    expect(prototypeShow(show(navigation, { journey: 'j1', step: 2 }), expected)).toEqual({
      journey: 'j1',
      step: 2,
    });
    expect(prototypeShow(show(navigation, { data: 'empty' }), expected)).toEqual({
      data: 'empty',
    });
    expect(prototypeShow(show(navigation), expected)).toEqual({});
  });
  it.each([
    ['another navigation', show(crypto.randomUUID(), { journey: 'j1', step: 0 })],
    [
      'another document',
      show(navigation, { journey: 'j1', step: 0, document: crypto.randomUUID() }),
    ],
    ['an extra field', show(navigation, { journey: 'j1', step: 0, action: 'delete' })],
    ['a bad key', show(navigation, { journey: '../x', step: 0 })],
    ['a fractional step', show(navigation, { journey: 'j1', step: 1.5 })],
    ['a step past the limit', show(navigation, { journey: 'j1', step: 1000 })],
    ['a step without a journey', show(navigation, { step: 1 })],
    ['an unknown data state', show(navigation, { data: 'secret' })],
    ['another type', show(navigation, { type: 'ape:prototype:discover' })],
    ['a long message', show(navigation, { journey: 'j1', step: 0, pad: 'x'.repeat(600) })],
    ['no string', { type: 'ape:prototype:show' }],
  ])('refuses %s', (_name, data) => {
    expect(prototypeShow(data, expected)).toBeUndefined();
  });
  it('refuses everything before the studio has issued a document nonce', () => {
    expect(
      prototypeShow(show(navigation, { journey: 'j1', step: 0 }), { navigation }),
    ).toBeUndefined();
  });
});

describe("the studio's preview steps the running app without a reload", () => {
  function mount() {
    vi.stubGlobal('parent', { postMessage: vi.fn() });
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', origin);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const navigation = crypto.randomUUID();
    const address = `/prototype?embed=1&studioPreview=1&stepCaption=1&apeNav=${navigation}`;
    history.replaceState(null, '', address);
    render(
      <PrototypeHomeRoute
        product="Example"
        locales={['en', 'es']}
        catalogs={[{ en, es }]}
        states={states}
        previewStates={{ empty: 'signed-out' }}
        journeys={journeys}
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
    const inbox = prototypeInbox();
    if (!inbox) throw new Error('No inbox');
    act(() =>
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source: window.parent,
          data: JSON.stringify({
            type: 'ape:prototype:discover',
            version: 2,
            navigation,
            hello: inbox.hello,
            document: nonce,
          }),
        }),
      ),
    );
    const studio = (inbox.port as unknown as PrototypeTestPort).peer;
    if (!studio) throw new Error('No studio port');
    const replies = () =>
      vi
        .mocked(inbox.port.postMessage)
        .mock.calls.map(([data]) => JSON.parse(data))
        .filter((message) => message.type === 'ape:prototype:reply');
    return { navigation, address, inbox, studio, replies };
  }
  const text = () => screen.getByTestId('screen').textContent;

  it('shows each asked step at once and answers its caption, keeping the same document', () => {
    const f = mount();
    const frame = screen.getByTestId('screen');
    expect(text()).toBe('home:');
    act(() => f.studio.postMessage(show(f.navigation, { journey: 'j1', step: 0 })));
    expect(text()).toBe('sign-in:');
    act(() => f.studio.postMessage(show(f.navigation, { journey: 'j1', step: 1 })));
    expect(text()).toBe('sign-in:wrong-password');
    expect(f.replies().at(-1)?.stepCaption).toMatchObject({ key: 'j1', step: 1 });
    act(() => f.studio.postMessage(show(f.navigation, { journey: 'j1', step: 0 })));
    expect(text()).toBe('sign-in:');
    act(() => f.studio.postMessage(show(f.navigation, { data: 'empty' })));
    expect(text()).toBe('sign-in:');
    expect(f.replies().at(-1)).not.toHaveProperty('stepCaption');
    // The same mounted app and the same address: nothing reloaded.
    expect(screen.getByTestId('screen')).toBe(frame);
    expect(new URL(location.href).searchParams.get('apeNav')).toBe(f.navigation);
  });

  it('says it plays show messages on its port before its first reply', () => {
    const f = mount();
    const types = vi
      .mocked(f.inbox.port.postMessage)
      .mock.calls.map(([data]) => JSON.parse(data).type);
    expect(types.slice(0, 2)).toEqual(['ape:prototype:player', 'ape:prototype:reply']);
    const note = JSON.parse(vi.mocked(f.inbox.port.postMessage).mock.calls[0]?.[0]);
    expect(note).toEqual({
      type: 'ape:prototype:player',
      version: 2,
      navigation: f.navigation,
      document: nonce,
    });
  });

  it('starts another journey, or a data choice, from the look before any journey', () => {
    const f = mount();
    act(() => f.studio.postMessage(show(f.navigation, { journey: 'j2', step: 2 })));
    expect(document.documentElement.lang).toBe('es');
    act(() => f.studio.postMessage(show(f.navigation, { journey: 'j1', step: 0 })));
    expect(document.documentElement.lang).toBe('en');
    act(() => f.studio.postMessage(show(f.navigation, { journey: 'j2', step: 2 })));
    expect(document.documentElement.lang).toBe('es');
    act(() => f.studio.postMessage(show(f.navigation, { data: 'full' })));
    expect(document.documentElement.lang).toBe('en');
  });

  it('ignores a show sent as a window message, or with a stale nonce', () => {
    const f = mount();
    act(() =>
      window.dispatchEvent(
        new MessageEvent('message', {
          origin,
          source: window.parent,
          data: show(f.navigation, { journey: 'j1', step: 1 }),
        }),
      ),
    );
    expect(text()).toBe('home:');
    act(() =>
      f.studio.postMessage(
        show(f.navigation, { journey: 'j1', step: 1, document: crypto.randomUUID() }),
      ),
    );
    expect(text()).toBe('home:');
  });
});
