import { prototypeNavigation, prototypeStudioOrigin } from './home-bridge.ts';
import { partAnswer, partAt, prototypePartAsk } from './home-part.ts';
import { type PrototypeShow, prototypeShow } from './home-show.ts';

/** Strict, small request schema; no actions or credentials, only an echoed document challenge. */
export function prototypeChallenge(
  event: MessageEvent,
  expected: { origin: string; parent: Window; navigation: string; hello: string },
): string | undefined {
  if (
    event.origin === 'null' ||
    event.origin !== expected.origin ||
    event.source !== expected.parent ||
    typeof event.data !== 'string' ||
    event.data.length > 512
  )
    return;
  try {
    const value = JSON.parse(event.data);
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== 'document,hello,navigation,type,version' ||
      value.type !== 'ape:prototype:discover' ||
      value.version !== 2 ||
      value.navigation !== expected.navigation ||
      value.hello !== expected.hello ||
      typeof value.document !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.document)
    )
      return;
    return value.document;
  } catch {
    return;
  }
}

export type PrototypeInbox = {
  origin: string;
  navigation: string;
  parent: Window;
  hello: string;
  port: MessagePort;
  nonce?: string;
  counter: number;
  reply?: (nonce: string) => void;
  /** The studio's preview player: what to show, read from this document's private port only. */
  show?: (choice: PrototypeShow) => void;
  close: () => void;
};
let inbox: PrototypeInbox | undefined;

/** Private module memory only; a hello transfers a port owned by this document, never stored on Window or in storage. */
export function prototypeInbox(): PrototypeInbox | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const origin = prototypeStudioOrigin();
  const navigation = prototypeNavigation(window.location.search);
  const parent = window.parent;
  if (!origin || !navigation || parent === window || origin === window.location.origin) {
    inbox?.close();
    inbox = undefined;
    return;
  }
  if (inbox?.origin === origin && inbox.navigation === navigation && inbox.parent === parent)
    return inbox;
  inbox?.close();
  const channel = new MessageChannel();
  const next: PrototypeInbox = {
    origin,
    navigation,
    parent,
    counter: 0,
    hello: Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join(''),
    port: channel.port1,
    close: () => {
      channel.port1.close();
      next.nonce = undefined;
      next.counter = 0;
      window.removeEventListener('message', receive);
      window.removeEventListener('pagehide', next.close);
      if (inbox === next) inbox = undefined;
    },
  };
  const receive = (event: MessageEvent) => {
    const nonce = prototypeChallenge(event, next);
    if (!nonce || next.nonce) return;
    next.nonce = nonce;
    next.counter = 0;
    next.reply?.(nonce);
  };
  channel.port1.onmessage = (event) => {
    const ask = prototypePartAsk(event.data, next);
    if (ask && next.nonce) {
      const expected = { navigation: next.navigation, nonce: next.nonce };
      next.port.postMessage(partAnswer(expected, ask, partAt(ask.x, ask.y)));
      return;
    }
    const choice = prototypeShow(event.data, next);
    if (choice) next.show?.(choice);
  };
  window.addEventListener('message', receive);
  window.addEventListener('pagehide', next.close);
  inbox = next;
  parent.postMessage(
    JSON.stringify({ type: 'ape:prototype:hello', version: 2, navigation, hello: next.hello }),
    origin,
    [channel.port2],
  );
  return next;
}
prototypeInbox();
