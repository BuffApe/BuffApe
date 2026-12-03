import { z } from 'zod';

export const PROTOTYPE_WAIT = 11_000;
export const PROTOTYPE_LIVENESS = 10_000;
/** getRandomValues also works on a configured HTTP studio; randomUUID requires HTTPS. */
export function prototypeNavigationId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 15) | 64;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const journeyKey = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/);
const journey = z.strictObject({
  key: journeyKey,
  title: z.string().trim().min(1).max(240),
  role: z.string().trim().max(120).optional(),
  steps: z.number().int().min(1).max(1000),
});
/** The app's own list rules and size; app-shell's home-bridge.ts holds the same two numbers. */
export const PROTOTYPE_JOURNEYS = 128;
export const PROTOTYPE_REPLY = 65_536;
export type LeftReason = 'key' | 'duplicate' | 'title' | 'steps' | 'shape' | 'limit';
export type Left = { reason: LeftReason; key?: string; count?: number; limit?: number };
/** Why the studio refused what the app sent: its reply (too-long, malformed) or its hello (origin, port). */
export type FrameCause = {
  code: 'too-long' | 'malformed' | 'origin' | 'opaque' | 'port' | 'hello' | 'navigation';
  length?: number;
  limit?: number;
  seen?: string;
  expected?: string;
};
const envelope = z.strictObject({
  type: z.literal('ape:prototype:reply'),
  version: z.literal(2),
  navigation: z.string().uuid(),
  document: z.string().uuid(),
  journeys: z.array(z.unknown()),
  cut: z.number().int().min(1).max(1_000_000).optional(),
  left: z
    .array(
      z.strictObject({
        reason: z.enum(['key', 'duplicate', 'title', 'steps']),
        key: z.string().max(80).optional(),
      }),
    )
    .max(16)
    .optional(),
  stepCaption: z
    .strictObject({
      key: journeyKey,
      step: z.number().int().min(0).max(999),
      text: z.string().trim().min(1).max(480),
    })
    .optional(),
  preview: z
    .array(z.enum(['full', 'empty', 'loading', 'error']))
    .max(4)
    .optional(),
});
export type PlayableJourney = z.infer<typeof journey>;
export type PrototypeDiscovery = Pick<z.infer<typeof envelope>, 'preview' | 'stepCaption'> & {
  journeys: PlayableJourney[];
  left?: Left[];
};
export type PrototypeReply = { discovery: PrototypeDiscovery } | { cause: FrameCause };
const heartbeat = z.strictObject({
  type: z.literal('ape:prototype:heartbeat'),
  version: z.literal(2),
  navigation: z.string().uuid(),
  document: z.string().uuid(),
  counter: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
});
type Expected = { origin: string; source: Window | null; navigation: string };

function payload(data: unknown, limit: number): unknown {
  if (typeof data !== 'string' || data.length > limit) return;
  try {
    return JSON.parse(data);
  } catch {
    return;
  }
}
const hello = z.strictObject({
  type: z.literal('ape:prototype:hello'),
  version: z.literal(2),
  navigation: z.string().uuid(),
  hello: z.string().regex(/^[a-f0-9]{32}$/),
});

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
/**
 * The same origin, or, when this page and both origins are on this computer, the same scheme and
 * port under another loopback spelling (a dev server may answer on localhost for 127.0.0.1).
 * Any other host or port stays an exact match.
 */
export function sameAppOrigin(seen: string, expected: string, page = window.location.hostname) {
  if (seen === expected) return true;
  try {
    const a = new URL(seen);
    const b = new URL(expected);
    return (
      LOOPBACK.includes(page) &&
      LOOPBACK.includes(a.hostname) &&
      LOOPBACK.includes(b.hostname) &&
      a.protocol === b.protocol &&
      a.port === b.port
    );
  } catch {
    return false;
  }
}

/**
 * Only the exact framed window can introduce its document-owned reply port. A hello from that
 * window (a small JSON message of type ape:prototype:hello) that fails a check is refused with
 * the check that failed, never silently: its shape or version, its origin (a null one apart), the
 * navigation id, or the number of ports. A message from any other window, and anything from the
 * framed window that is not a hello, is ignored.
 */
export function prototypeHello(event: MessageEvent, expected: Expected) {
  if (!expected.source || event.source !== expected.source) return;
  const value = payload(event.data, 512);
  if ((value as { type?: unknown } | null)?.type !== 'ape:prototype:hello') return;
  const answer = hello.safeParse(value);
  if (!answer.success) return { cause: { code: 'hello' } as FrameCause };
  if (event.origin === 'null')
    return { cause: { code: 'opaque', expected: expected.origin } as FrameCause };
  if (!sameAppOrigin(event.origin, expected.origin))
    return {
      cause: { code: 'origin', seen: event.origin, expected: expected.origin } as FrameCause,
    };
  if (answer.data.navigation !== expected.navigation)
    return { cause: { code: 'navigation' } as FrameCause };
  if (event.ports.length !== 1) return { cause: { code: 'port' } as FrameCause };
  return { hello: answer.data.hello, port: event.ports[0] as MessagePort, origin: event.origin };
}

export function prototypeAddress(value: string | undefined): URL | undefined {
  if (
    !value ||
    value.length > 2048 ||
    /[\s\\]/.test(value) ||
    [...value].some((character) => character.charCodeAt(0) < 32)
  )
    return;
  try {
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      /%40|%3a|@/i.test(url.pathname)
    )
      return;
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/prototype`;
    url.search = '';
    url.hash = '';
    return url;
  } catch {
    return;
  }
}

/** One journey that fails its rules is left out, with the first rule it broke; the rest stay. */
function readJourney(
  item: unknown,
  seen: Set<string>,
): { journey: PlayableJourney } | { left: Left } {
  const parsed = journey.safeParse(item);
  const raw = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
  const key = typeof raw.key === 'string' ? raw.key.slice(0, 80) : undefined;
  if (parsed.success) {
    if (seen.has(parsed.data.key)) return { left: { reason: 'duplicate', key } };
    seen.add(parsed.data.key);
    return { journey: parsed.data };
  }
  const bad = new Set(parsed.error.issues.map((issue) => issue.path[0]));
  if (bad.has('key')) return { left: { reason: 'key' } };
  const reason = bad.has('title') ? 'title' : bad.has('steps') ? 'steps' : 'shape';
  return { left: { reason, key } };
}

/**
 * The hello-authenticated port supplies bounded public journeys. A reply over PROTOTYPE_REPLY
 * characters or with a broken envelope is refused whole, with its cause; a bad journey is left
 * out and the others stay. Anything that is not a reply is undefined (the caller tries a beat).
 */
export function prototypeReply(
  data: unknown,
  expected: { navigation: string; document: string },
): PrototypeReply | undefined {
  if (typeof data !== 'string') return;
  if (data.length > PROTOTYPE_REPLY)
    return { cause: { code: 'too-long', length: data.length, limit: PROTOTYPE_REPLY } };
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return;
  }
  if ((value as { type?: unknown } | null)?.type !== 'ape:prototype:reply') return;
  const answer = envelope.safeParse(value);
  if (!answer.success) return { cause: { code: 'malformed' } };
  const message = answer.data;
  if (message.navigation !== expected.navigation || message.document !== expected.document) return;
  const seen = new Set<string>();
  const journeys: PlayableJourney[] = [];
  // What the app itself left out: a key that is not a valid journey key never reaches a sentence.
  const left: Left[] = (message.left ?? []).map(({ reason, key }) =>
    key === undefined || journeyKey.safeParse(key).success ? { reason, key } : { reason: 'key' },
  );
  message.journeys.forEach((item, index) => {
    if (index >= PROTOTYPE_JOURNEYS) return;
    const read = readJourney(item, seen);
    if ('journey' in read) journeys.push(read.journey);
    else left.push(read.left);
  });
  const past = Math.max(0, message.journeys.length - PROTOTYPE_JOURNEYS) + (message.cut ?? 0);
  if (past > 0)
    left.push({
      reason: 'limit',
      count: message.journeys.length + (message.cut ?? 0) + (message.left?.length ?? 0),
      limit: PROTOTYPE_JOURNEYS,
    });
  const { preview, stepCaption } = message;
  const caption =
    stepCaption &&
    journeys.some((entry) => entry.key === stepCaption.key && stepCaption.step < entry.steps);
  return {
    discovery: {
      journeys,
      preview,
      ...(caption ? { stepCaption } : {}),
      ...(left.length ? { left } : {}),
    },
  };
}

export function prototypeReady(
  data: unknown,
  expected: { navigation: string; document: string },
): PrototypeDiscovery | undefined {
  const reply = prototypeReply(data, expected);
  return reply && 'discovery' in reply ? reply.discovery : undefined;
}

const player = z.strictObject({
  type: z.literal('ape:prototype:player'),
  version: z.literal(2),
  navigation: z.string().uuid(),
  document: z.string().uuid(),
});
/**
 * The app says, on its private port and before its reply, that it plays the studio's show
 * messages. An app without it (an older app-shell) is reloaded at each step instead.
 */
export function prototypePlayer(
  data: unknown,
  expected: { navigation: string; document: string },
): boolean {
  const answer = player.safeParse(payload(data, 512));
  return (
    answer.success &&
    answer.data.navigation === expected.navigation &&
    answer.data.document === expected.document
  );
}

/** Heartbeats renew an existing proof; they never discover journeys or enable a waiting frame. */
export function prototypeHeartbeat(
  data: unknown,
  expected: { navigation: string; document: string },
): number | undefined {
  const answer = heartbeat.safeParse(payload(data, 512));
  if (
    answer.success &&
    answer.data.navigation === expected.navigation &&
    answer.data.document === expected.document
  )
    return answer.data.counter;
}
