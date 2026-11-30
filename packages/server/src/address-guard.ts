import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { domainToASCII, domainToUnicode } from 'node:url';
import { isPublicAddress } from './address-ranges.ts';

/*
 * The host guard (docs/plans/address-guard.md): a host a person typed is looked up ONCE, every
 * answer must be public, and the caller connects to the one checked IP it gets back.
 */

/** Why a host was refused: a closed set, each with one fixed sentence in `core.addressGuard.*`. */
export const ADDRESS_REFUSALS = [
  'private',
  'unresolved',
  'port',
  'name',
  'timeout',
  'scheme',
  'redirects',
] as const;
export type AddressRefusal = (typeof ADDRESS_REFUSALS)[number];

/** A refusal. Its message is its reason: what the resolver said or answered is never kept. */
export class AddressRefused extends Error {
  readonly reason: AddressRefusal;
  constructor(reason: AddressRefusal) {
    super(reason);
    this.name = 'AddressRefused';
    this.reason = reason;
  }
}

/** The translation key of a refusal's sentence (no arguments). */
export const addressRefusalKey = (reason: AddressRefusal) => `core.addressGuard.${reason}`;

/** What a caller connects with, as is: no second lookup, by name, anywhere. */
export interface ConnectTo {
  /** The checked IP, the first the resolver gave. Connect to this and to nothing else. */
  address: string;
  family: 4 | 6;
  port: number;
  /** The name typed, for TLS (SNI and the certificate's name). Absent for a typed IP: SNI takes none. */
  servername?: string;
  /** The name typed, for the `Host` header (an IPv6 literal in brackets). */
  hostHeader: string;
}

export type Resolver = (host: string) => Promise<readonly { address: string; family: number }[]>;

export interface GuardOptions {
  /** Looks a name up. Production: `dns.lookup` with `all: true`; tests pass their own. */
  resolver?: Resolver;
  /** Only these ports pass. A missing or invalid list refuses every port. */
  ports: readonly number[];
  /** The time limit of the lookup in milliseconds (5000). */
  timeoutMs?: number;
}

const systemResolver: Resolver = (host) => lookup(host, { all: true, verbatim: true });
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const INSIDE = /(?:^|\.)(?:localhost|local|internal)$/;
const refuse = (reason: AddressRefusal): never => {
  throw new AddressRefused(reason);
};

/** An `xn--` label is trusted only when it decodes and encodes back to itself, as a library would read it. */
const punycodeIsSound = (label: string) =>
  !label.startsWith('xn--') ||
  (domainToUnicode(label) !== label && domainToASCII(domainToUnicode(label)) === label);

export interface TypedHost {
  /** Folded to lower case, without brackets. */
  name: string;
  /** Set when the text is an IP address, which needs no lookup. */
  literal?: string;
}

/** Read what a person typed as a host: a plain name or a plain IP address, or refuse. */
export function parseHost(typed: unknown): TypedHost {
  const text = typeof typed === 'string' ? typed.trim() : '';
  if (!text || text.length > 253) return refuse('name');
  const bracketed = /^\[.*\]$/.test(text);
  const bare = bracketed ? text.slice(1, -1) : text;
  if (bracketed && !bare.includes(':')) return refuse('name'); // brackets hold an IPv6 address only
  // ASCII is tested before the case is folded: some look-alikes fold to ASCII letters.
  if (!/^[A-Za-z0-9.:-]+$/.test(bare)) return refuse('name');
  const name = bare.toLowerCase();
  if (name.includes(':')) return isIP(name) === 6 ? { name, literal: name } : refuse('name');
  if (isIP(name) === 4) return { name, literal: name };
  if (INSIDE.test(name)) return refuse('private');
  const labels = name.split('.');
  // Two labels at least and a last one that starts with a letter: `2130706433`, `127.1`,
  // `0x7f.1` and a bare `intranet` that a resolver might complete are never looked up.
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return refuse('name');
  if (!/^[a-z]/.test(labels[labels.length - 1] ?? '')) return refuse('name');
  if (!labels.every(punycodeIsSound)) return refuse('name');
  return { name };
}

function isPort(port: unknown): port is number {
  return typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65535;
}

function checkPort(port: unknown, ports: readonly number[]): number {
  if (!isPort(port) || !Array.isArray(ports)) return refuse('port');
  let found = false;
  for (let index = 0; index < ports.length; index++) {
    const allowed = ports[index];
    if (!isPort(allowed)) return refuse('port');
    if (allowed === port) found = true;
  }
  return found ? port : refuse('port');
}

const TIMED_OUT = Symbol('timed out');

/** One lookup within the time limit; any failure is `unresolved`, a slow one `timeout`. */
async function lookupWithin(name: string, options: GuardOptions): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), options.timeoutMs ?? 5000);
  });
  let answer: unknown;
  try {
    answer = await Promise.race([(options.resolver ?? systemResolver)(name), limit]);
  } catch {
    return refuse('unresolved'); // what the resolver said is dropped here
  } finally {
    clearTimeout(timer);
  }
  return answer === TIMED_OUT ? refuse('timeout') : answer;
}

/** Read each DNS slot once, and return an empty list if any entry is malformed. */
function answerAddresses(answer: unknown): string[] {
  if (!Array.isArray(answer)) return [];
  const addresses: string[] = [];
  for (let index = 0, length = answer.length; index < length; index++) {
    const entry: unknown = Object.hasOwn(answer, index) ? answer[index] : undefined;
    if (!entry || typeof entry !== 'object') return [];
    const { address, family } = entry as { address?: unknown; family?: unknown };
    if (typeof address !== 'string' || (family !== 4 && family !== 6) || isIP(address) !== family)
      return [];
    addresses.push(address);
  }
  return addresses;
}

/** Every answer must be an address and public; the first one is what the caller connects to. */
function checked(answer: unknown): string {
  let addresses: string[];
  try {
    addresses = answerAddresses(answer);
  } catch {
    return refuse('unresolved');
  }
  const [first] = addresses;
  if (first === undefined) return refuse('unresolved');
  if (!addresses.every(isPublicAddress)) return refuse('private');
  return first;
}

/**
 * Check a host a person typed and a port, and return where to connect. Refuses with an
 * `AddressRefused` (docs/plans/address-guard.md). The lookup happens once, here.
 */
export async function resolveGuarded(
  host: string,
  port: number,
  options: GuardOptions,
): Promise<ConnectTo> {
  if (!options) return refuse('unresolved');
  const { name, literal } = parseHost(host);
  const checkedPort = checkPort(port, options.ports);
  const address = checked(
    literal ? [{ address: literal, family: isIP(literal) }] : await lookupWithin(name, options),
  );
  const family = isIP(address) === 6 ? 6 : 4;
  const hostHeader = literal && family === 6 ? `[${name}]` : name;
  return {
    address,
    family,
    port: checkedPort,
    ...(literal ? {} : { servername: name }),
    hostHeader,
  };
}

/** What `net.connect` and `tls.connect` take: the checked IP, and the typed name for the certificate. */
export function connectOptions(to: ConnectTo): { host: string; port: number; servername?: string } {
  return {
    host: to.address,
    port: to.port,
    ...(to.servername ? { servername: to.servername } : {}),
  };
}
