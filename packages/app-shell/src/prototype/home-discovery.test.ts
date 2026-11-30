import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prototypeTestChannels } from '../../test/prototype-channel.ts';
import { prototypeChallenge, prototypeInbox } from './home-challenge.ts';

beforeEach(() => prototypeTestChannels());
afterEach(() => {
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  prototypeInbox();
});

const parent = {} as Window;
const expected = {
  parent,
  origin: 'https://studio.example.test',
  navigation: crypto.randomUUID(),
  hello: 'a'.repeat(32),
};
const request = {
  type: 'ape:prototype:discover',
  version: 2,
  navigation: expected.navigation,
  hello: expected.hello,
  document: crypto.randomUUID(),
};
const event = (
  data: unknown = JSON.stringify(request),
  origin = expected.origin,
  source = parent,
) => new MessageEvent('message', { data, origin, source });
describe('the app accepts only a small discovery challenge from its exact studio parent', () => {
  it('an interactive document announces a private port and accepts only its own hello challenge once', () => {
    vi.stubEnv('EXPO_PUBLIC_STUDIO_ORIGIN', expected.origin);
    const postMessage = vi.fn();
    const parent = { postMessage } as unknown as Window;
    vi.stubGlobal('parent', parent);
    history.replaceState(null, '', `/prototype?embed=1&apeNav=${expected.navigation}`);
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const inbox = prototypeInbox();
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        type: 'ape:prototype:hello',
        version: 2,
        navigation: expected.navigation,
        hello: inbox?.hello,
      }),
      expected.origin,
      [expect.anything()],
    );
    const reply = (patch = {}) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: expected.origin,
          source: parent,
          data: JSON.stringify({ ...request, hello: inbox?.hello, ...patch }),
        }),
      );
    reply({ hello: expected.hello });
    expect(inbox?.nonce).toBeUndefined();
    reply();
    expect(inbox?.nonce).toBe(request.document);
    reply({ document: crypto.randomUUID() });
    expect(inbox?.nonce).toBe(request.document);
    expect(window.name).not.toContain(request.document);
    expect(JSON.stringify(sessionStorage)).not.toContain(request.document);
    expect(new URL(location.href).href).not.toContain(request.document);
    window.dispatchEvent(new Event('pagehide'));
    expect(inbox?.nonce).toBeUndefined();
    expect(inbox?.port.close).toHaveBeenCalledOnce();
    const after = prototypeInbox();
    expect(after?.hello).not.toBe(inbox?.hello);
  });
  it('accepts the nonce, never an action or credentials', () => {
    expect(prototypeChallenge(event(), expected)).toBe(request.document);
    for (const origin of [
      'null',
      'https://other.example.test',
      'http://studio.example.test',
      'https://studio.example.test:8443',
    ])
      expect(prototypeChallenge(event(undefined, origin), expected)).toBeUndefined();
    expect(prototypeChallenge(event(undefined, undefined, {} as Window), expected)).toBeUndefined();
  });
  it.each([
    null,
    {},
    [],
    '{',
    'x'.repeat(513),
    `${JSON.stringify(request)}${' '.repeat(513)}`,
    ...[
      { version: 1 },
      { navigation: crypto.randomUUID() },
      { hello: 'b'.repeat(32) },
      { document: '' },
      { document: 1 },
      { document: 'old' },
      { type: 'approve' },
      { token: 'private' },
      { actions: [] },
    ].map((patch) => JSON.stringify({ ...request, ...patch })),
  ])('refuses malformed, oversized or overprivileged requests %#', (data) => {
    expect(prototypeChallenge(event(data), expected)).toBeUndefined();
  });
});
