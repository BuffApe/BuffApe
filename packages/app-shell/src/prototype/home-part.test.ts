import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type PrototypeTestPort, prototypeTestChannels } from '../../test/prototype-channel.ts';
import { prototypeInbox } from './home-challenge.ts';
import { PART_NAME, partAnswer, partAt, prototypePartAsk } from './home-part.ts';

const nonce = '4a4b4c4d-1234-4abc-9abc-abcdefabcdef';
const origin = 'https://studio.example.test';
const navigation = crypto.randomUUID();
const expected = { navigation, nonce };
const ask = (patch: object = {}) =>
  JSON.stringify({
    type: 'ape:prototype:part',
    version: 2,
    navigation,
    document: nonce,
    ask: 1,
    x: 10,
    y: 20,
    ...patch,
  });

beforeEach(() => prototypeTestChannels());
afterEach(() => {
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  prototypeInbox();
});

describe('the part ask is read strictly', () => {
  it('takes an ask number and a point', () => {
    expect(prototypePartAsk(ask(), expected)).toEqual({ ask: 1, x: 10, y: 20 });
  });
  it.each([
    ['another navigation', ask({ navigation: crypto.randomUUID() })],
    ['another document', ask({ document: crypto.randomUUID() })],
    ['an extra field', ask({ token: 'x' })],
    ['another type', ask({ type: 'ape:prototype:show' })],
    ['a negative point', ask({ x: -1 })],
    ['a point that is not a number', ask({ y: '20' })],
    ['a fractional ask', ask({ ask: 1.5 })],
    ['too long', ask({ x: 1 }).padEnd(600, ' ')],
    ['not JSON', '{'],
  ])('refuses %s', (_, data) => {
    expect(prototypePartAsk(data, expected)).toBeUndefined();
  });
  it('refuses any ask before the studio gave this document its nonce', () => {
    expect(prototypePartAsk(ask(), { navigation })).toBeUndefined();
  });
});

describe('the answer names the part and its box, nothing else', () => {
  function place(html: string, hit: string) {
    document.body.innerHTML = html;
    const element = document.querySelector(hit) as Element;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(4.4, 8.6, 100, 20),
    );
    document.elementFromPoint = vi.fn(() => element);
  }
  it('uses the nearest accessible label', () => {
    place('<div aria-label="Price"><span id="hit">$34</span></div>', '#hit');
    expect(partAt(1, 1)?.name).toBe('Price');
  });
  it('turns a test id into words', () => {
    place('<div data-testid="add-to_basket"><b id="hit">Add</b></div>', '#hit');
    expect(partAt(1, 1)?.name).toBe('add to basket');
  });
  it('gives no name for an unnamed part, or for a label too long to be a name', () => {
    place('<p id="hit">Free delivery over $50</p>', '#hit');
    expect(partAt(1, 1)).toEqual({ box: { x: 4, y: 9, w: 100, h: 20 } });
    place(`<p id="hit" aria-label="${'a'.repeat(PART_NAME + 1)}">x</p>`, '#hit');
    expect(partAt(1, 1)?.name).toBeUndefined();
  });
  it("never sends the part's text", () => {
    place('<div aria-label="Price"><span id="hit">$34 secret</span></div>', '#hit');
    const answer = partAnswer(expected, { ask: 3, x: 1, y: 1 }, partAt(1, 1));
    expect(answer).not.toContain('secret');
    expect(JSON.parse(answer)).toEqual({
      type: 'ape:prototype:spot',
      version: 2,
      navigation,
      document: nonce,
      ask: 3,
      name: 'Price',
      box: { x: 4, y: 9, w: 100, h: 20 },
      scroll: { page: { x: 0, y: 0 }, inner: { x: 0, y: 0 } },
    });
  });
  it('says how far the page and its tallest scroller are scrolled', () => {
    document.body.innerHTML =
      '<div id="small" style="overflow-y:auto"></div><div id="list" style="overflow-y:auto"></div>';
    const sizes = { small: [120, 100, 10], list: [2000, 600, 640] } as const;
    for (const [id, [height, client, top]] of Object.entries(sizes)) {
      const el = document.getElementById(id) as HTMLElement;
      Object.defineProperty(el, 'scrollHeight', { value: height });
      Object.defineProperty(el, 'clientHeight', { value: client });
      el.scrollTop = top;
    }
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(30.4);
    expect(JSON.parse(partAnswer(expected, { ask: 1, x: 1, y: 1 }, undefined)).scroll).toEqual({
      page: { x: 0, y: 30 },
      inner: { x: 0, y: 640 },
    });
  });
});

describe('the running app answers on its private port only', () => {
  it('answers an ask from the studio, and nothing on the window', () => {
    vi.stubGlobal('parent', { postMessage: vi.fn() });
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', origin);
    history.replaceState(null, '', `/prototype?embed=1&studioPreview=1&apeNav=${navigation}`);
    document.body.innerHTML = '<button aria-label="Pay">Pay</button>';
    document.elementFromPoint = vi.fn(() => document.querySelector('button'));
    const inbox = prototypeInbox();
    if (!inbox) throw new Error('No inbox');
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
    );
    // The same ask on the window is not the port: no answer.
    window.dispatchEvent(
      new MessageEvent('message', { origin, source: window.parent, data: ask() }),
    );
    expect(inbox.port.postMessage).not.toHaveBeenCalled();
    const studio = (inbox.port as unknown as PrototypeTestPort).peer;
    studio?.postMessage(ask({ ask: 7 }));
    const sent = vi.mocked(inbox.port.postMessage).mock.calls.map(([data]) => JSON.parse(data));
    expect(sent).toEqual([expect.objectContaining({ ask: 7, name: 'Pay' })]);
  });
});
