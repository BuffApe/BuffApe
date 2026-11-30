import { describe, expect, it } from 'vitest';
import {
  PROTOTYPE_JOURNEYS as APP_JOURNEYS,
  PROTOTYPE_REPLY as APP_REPLY,
} from '../../../../../app-shell/src/prototype/home-bridge.ts';
import {
  PROTOTYPE_JOURNEYS,
  PROTOTYPE_REPLY,
  prototypeAddress,
  prototypeHello,
  prototypeReply,
  prototypeReady as readReady,
  sameAppOrigin,
} from './prototype-bridge.ts';

const navigation = '6b997770-ae43-4f92-a619-f432a8eb17d6';
const source = {} as Window;
const document = '4a4b4c4d-1234-4abc-9abc-abcdefabcdef';
const expected = { origin: 'https://app.example.test', source, navigation, document };
const message = {
  type: 'ape:prototype:reply',
  version: 2,
  navigation,
  document,
  journeys: [{ key: 'write', title: 'Write a note', steps: 3 }],
};
const event = (
  data: unknown = JSON.stringify(message),
  origin = expected.origin,
  window = source,
) => ({ data, origin, source: window }) as MessageEvent;

const prototypeReady = (event: MessageEvent, expected: { navigation: string; document: string }) =>
  readReady(event.data, expected);

describe('prototype discovery is a bounded, one-way acknowledgement', () => {
  it('binds a port reply to the current nonce and navigation', () => {
    expect(prototypeReady(event(), expected)).toEqual({ journeys: message.journeys });
    expect(
      prototypeReady(event(), { ...expected, navigation: crypto.randomUUID() }),
    ).toBeUndefined();
    expect(prototypeReady(event(), { ...expected, document: crypto.randomUUID() })).toBeUndefined();
  });
  it.each([
    null,
    {},
    'no json',
    'x'.repeat(16385),
    JSON.stringify({ ...message, version: 0 }),
    JSON.stringify({ ...message, document: undefined }),
    JSON.stringify({ ...message, document: 'old' }),
    JSON.stringify({ ...message, type: 'approve' }),
    JSON.stringify({ ...message, token: 'private' }),
    JSON.stringify({ ...message, preview: ['private'] }),
    JSON.stringify({ ...message, preview: Array(5).fill('empty') }),
    JSON.stringify({ ...message, stepCaption: { key: 'write', step: 0, text: 'x'.repeat(481) } }),
  ])('ignores malformed, oversized or overprivileged data: %#', (data) => {
    expect(prototypeReady(event(data), expected)).toBeUndefined();
  });
  it('accepts an empty executable journey list, never inventing a journey', () => {
    expect(prototypeReady(event(JSON.stringify({ ...message, journeys: [] })), expected)).toEqual({
      journeys: [],
    });
  });
  it('accepts bounded public data choices and journey roles', () => {
    const journeys = [{ ...message.journeys[0], role: 'Member' }];
    const preview = ['full', 'empty', 'loading', 'error'];
    expect(
      prototypeReady(event(JSON.stringify({ ...message, journeys, preview })), expected),
    ).toEqual({ journeys, preview });
  });
  it('accepts the public caption for an advertised journey step', () => {
    const stepCaption = { key: 'write', step: 1, text: 'Write the title.' };
    expect(prototypeReady(event(JSON.stringify({ ...message, stepCaption })), expected)).toEqual({
      journeys: message.journeys,
      stepCaption,
    });
  });
  it('does not coerce non-string messages', () => {
    expect(
      prototypeReady(event({ toString: () => JSON.stringify(message) }), expected),
    ).toBeUndefined();
  });
  const many = (count: number, patch: (n: number) => object = () => ({})) =>
    Array.from({ length: count }, (_, n) => ({
      key: `j${n}`,
      title: 'A journey',
      steps: 1,
      ...patch(n),
    }));
  const reply = (journeys: unknown[], more: object = {}) =>
    prototypeReply(JSON.stringify({ ...message, journeys, ...more }), expected);
  it('shares its two limits with the app', () => {
    expect([PROTOTYPE_JOURNEYS, PROTOTYPE_REPLY]).toEqual([128, 65_536]);
    expect([APP_JOURNEYS, APP_REPLY]).toEqual([PROTOTYPE_JOURNEYS, PROTOTYPE_REPLY]);
  });
  it('accepts 51 journeys and 128, with nothing left out', () => {
    expect(reply(many(51))).toEqual({ discovery: { journeys: many(51) } });
    expect(reply(many(128))).toEqual({ discovery: { journeys: many(128) } });
  });
  it('shows the first 128 and says how many the app listed', () => {
    expect(reply(many(129))).toEqual({
      discovery: { journeys: many(128), left: [{ reason: 'limit', count: 129, limit: 128 }] },
    });
    expect(reply(many(128), { cut: 3 })).toEqual({
      discovery: { journeys: many(128), left: [{ reason: 'limit', count: 131, limit: 128 }] },
    });
  });
  it('leaves out one bad journey with its cause and keeps the others', () => {
    const [good] = many(1);
    const answer = reply([
      good,
      { ...good, key: '../x' },
      { ...good },
      { ...good, key: 'a', title: '' },
      { ...good, key: 'b', title: 'x'.repeat(241) },
      { ...good, key: 'c', steps: 0 },
      { ...good, key: 'd', steps: 1001 },
      { ...good, key: 'e', actions: [] },
      'text',
    ]);
    expect(answer).toEqual({
      discovery: {
        journeys: [good],
        left: [
          { reason: 'key' },
          { reason: 'duplicate', key: 'j0' },
          { reason: 'title', key: 'a' },
          { reason: 'title', key: 'b' },
          { reason: 'steps', key: 'c' },
          { reason: 'steps', key: 'd' },
          { reason: 'shape', key: 'e' },
          { reason: 'shape' },
        ],
      },
    });
  });
  it('carries what the app itself left out, and drops a caption for a journey left out', () => {
    const answer = reply(
      many(1, () => ({ key: 'write' })),
      {
        left: [{ reason: 'steps', key: 'huge' }],
        stepCaption: { key: 'gone', step: 0, text: 'Hello' },
      },
    );
    expect(answer).toEqual({
      discovery: {
        journeys: [{ key: 'write', title: 'A journey', steps: 1 }],
        left: [{ reason: 'steps', key: 'huge' }],
      },
    });
    expect(
      reply(
        many(1, () => ({ key: 'write' })),
        { stepCaption: { key: 'write', step: 1, text: 'x' } },
      ),
    ).toEqual({ discovery: { journeys: [{ key: 'write', title: 'A journey', steps: 1 }] } });
  });
  it('turns an app-supplied key that is not a journey key into a plain key sentence', () => {
    const answer = reply(many(1), {
      left: [
        { reason: 'title', key: 'fine-key' },
        { reason: 'steps', key: '<b>x</b>' },
      ],
    });
    expect(answer).toEqual({
      discovery: {
        journeys: many(1),
        left: [{ reason: 'title', key: 'fine-key' }, { reason: 'key' }],
      },
    });
  });
  it('refuses a reply over the size limit whole, with its length', () => {
    const long = JSON.stringify({
      ...message,
      journeys: many(1, () => ({ title: 'x'.repeat(240) })),
      pad: 'p'.repeat(PROTOTYPE_REPLY),
    });
    expect(prototypeReply(long, expected)).toEqual({
      cause: { code: 'too-long', length: long.length, limit: PROTOTYPE_REPLY },
    });
    const widest = many(128, (n) => ({
      key: `${n}`.padEnd(80, 'k'),
      title: 'T'.repeat(240),
      role: 'R'.repeat(120),
    }));
    const data = JSON.stringify({ ...message, journeys: widest });
    expect(data.length).toBeGreaterThan(50_000);
    expect(data.length).toBeLessThanOrEqual(PROTOTYPE_REPLY);
    expect(prototypeReply(data, expected)).toHaveProperty('discovery');
  });
  it('refuses a broken envelope whole, as malformed, but ignores what is not a reply', () => {
    for (const patch of [
      { token: 'private' },
      { version: 3 },
      { preview: ['private'] },
      { journeys: 'no' },
    ])
      expect(prototypeReply(JSON.stringify({ ...message, ...patch }), expected)).toEqual({
        cause: { code: 'malformed' },
      });
    expect(
      prototypeReply(JSON.stringify({ ...message, type: 'approve' }), expected),
    ).toBeUndefined();
    expect(prototypeReply('no json', expected)).toBeUndefined();
  });
});

describe('unsolicited ready signals contain no readiness proof', () => {
  const signal = JSON.stringify({ type: 'ape:prototype:ready', version: 2, navigation });
  it('checks the exact source, origin, navigation and small strict schema', () => {
    expect(prototypeReady(event(signal), expected)).toBeUndefined();
    expect(prototypeReady(event(signal, 'null'), expected)).toBeUndefined();
    expect(prototypeReady(event(signal, 'https://wrong.test'), expected)).toBeUndefined();
    expect(prototypeReady(event(signal, undefined, {} as Window), expected)).toBeUndefined();
    expect(prototypeReady(event(`${signal}${' '.repeat(513)}`), expected)).toBeUndefined();
    expect(
      prototypeReady(event(JSON.stringify({ ...JSON.parse(signal), journeys: [] })), expected),
    ).toBeUndefined();
  });
});

describe('configured app URLs', () => {
  it('keeps a configured base path and removes no credentials by silently accepting them', () => {
    expect(prototypeAddress('https://app.example.test/base/')?.href).toBe(
      'https://app.example.test/base/prototype',
    );
  });
  it.each([
    undefined,
    '',
    'javascript:alert(1)',
    'data:text/html,x',
    '//app.example.test',
    'https://user:pass@app.example.test',
    'https://app.example.test/u%3ap%40host',
    'https:\\app.example.test',
    ' https://app.example.test',
    `https://app.example.test/${String.fromCharCode(0)}`,
    'x'.repeat(2049),
  ])('refuses %j', (url) => {
    expect(prototypeAddress(url)).toBeUndefined();
  });
});

describe('the hello is accepted only from the framed window, with loopback spellings of one port', () => {
  const helloData = JSON.stringify({
    type: 'ape:prototype:hello',
    version: 2,
    navigation,
    hello: 'a'.repeat(32),
  });
  const port = {} as MessagePort;
  const hello = (
    patch: Partial<{ origin: string; source: Window; ports: MessagePort[]; data: string }> = {},
    page = 'http://127.0.0.1:4702',
  ) =>
    prototypeHello(
      { data: helloData, origin: page, source, ports: [port], ...patch } as unknown as MessageEvent,
      { origin: page, source, navigation },
    );
  it('accepts the exact origin and returns it for the challenge', () => {
    expect(hello()).toEqual({ hello: 'a'.repeat(32), port, origin: 'http://127.0.0.1:4702' });
  });
  it('compares loopback spellings only on a loopback page, scheme and port included', () => {
    expect(sameAppOrigin('http://localhost:1', 'http://127.0.0.1:1', 'localhost')).toBe(true);
    expect(sameAppOrigin('http://[::1]:1', 'http://localhost:1', '127.0.0.1')).toBe(true);
    expect(sameAppOrigin('http://localhost:1', 'http://127.0.0.1:1', 'studio.example.test')).toBe(
      false,
    );
    expect(sameAppOrigin('http://localhost:1', 'http://127.0.0.1:2', 'localhost')).toBe(false);
    expect(sameAppOrigin('https://localhost:1', 'http://127.0.0.1:1', 'localhost')).toBe(false);
    expect(sameAppOrigin('http://evil.test:1', 'http://127.0.0.1:1', 'localhost')).toBe(false);
    expect(sameAppOrigin('not a url', 'http://127.0.0.1:1', 'localhost')).toBe(false);
  });
  it('says why a hello from the framed window was refused, and ignores everything else', () => {
    expect(hello({ origin: 'http://localhost:4703' })).toEqual({
      cause: { code: 'origin', seen: 'http://localhost:4703', expected: 'http://127.0.0.1:4702' },
    });
    expect(hello({ ports: [] })).toEqual({ cause: { code: 'port' } });
    expect(hello({ origin: 'null' })).toEqual({
      cause: { code: 'opaque', expected: 'http://127.0.0.1:4702' },
    });
    expect(hello({ source: {} as Window })).toBeUndefined();
    expect(hello({ data: 'x' })).toBeUndefined();
    expect(hello({ data: helloData.replace(navigation, crypto.randomUUID()) })).toEqual({
      cause: { code: 'navigation' },
    });
    expect(hello({ data: helloData.replace('"version":2', '"version":1') })).toEqual({
      cause: { code: 'hello' },
    });
    expect(hello({ data: JSON.stringify({ type: 'ape:prototype:reply' }) })).toBeUndefined();
    expect(hello({ data: helloData + ' '.repeat(513) })).toBeUndefined();
  });
});
