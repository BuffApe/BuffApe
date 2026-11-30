import {
  AddressRefused,
  type ConnectTo,
  type GuardOptions,
  parseHost,
  resolveGuarded,
} from './address-guard.ts';

/*
 * The same guard on a redirect (docs/plans/address-guard.md): before a caller follows a Location
 * header, the new host is read as raw text, looked up afresh and checked like a typed one.
 */

export interface RedirectOptions extends GuardOptions {
  /** How many redirects the caller already followed for this request (0). */
  followed?: number;
  /** The most redirects the caller follows (5). */
  maxRedirects?: number;
  /** Allow `https` to redirect to plain `http` (no). */
  allowHttp?: boolean;
}

export interface GuardedRedirect {
  /** The absolute URL to request. */
  url: URL;
  /** Where to connect for it: the checked IP, with `hostHeader` carrying a non-default port. */
  connectTo: ConnectTo;
}

const refuse = (reason: 'name' | 'scheme' | 'port' | 'redirects'): never => {
  throw new AddressRefused(reason);
};
const HOSTED = /^(?:([A-Za-z][A-Za-z0-9+.-]*):)?\/\/([^/?#]*)/;
const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;
const AUTHORITY = /^(\[[^\]]*\]|[^:[\]]*)(?::(.*))?$/;

/** Characters a URL parser would repair (a space, a control character, a backslash). */
const REPAIRABLE = /[\p{Cc}\p{White_Space}\\]/u;

/** The host and port text of a Location that names its own host (`//host` or `scheme://host`). */
function rawAuthority(authority: string): { host: string; port?: string } {
  const parts = authority.includes('@') ? null : AUTHORITY.exec(authority);
  if (!parts) return refuse('name');
  const [, host = '', port] = parts;
  if ((port !== undefined && !/^[1-9]\d{0,4}$/.test(port)) || Number(port) > 65535)
    return refuse('port');
  return { host, ...(port === undefined ? {} : { port }) };
}

/**
 * Check a `Location` header sent by `currentUrl`: resolve it (relative or absolute), allow only
 * `http` and `https`, and run the host guard on its host. Refuses with an `AddressRefused`.
 */
export async function guardRedirect(
  location: string,
  currentUrl: string | URL,
  options: RedirectOptions,
): Promise<GuardedRedirect> {
  if (!options) return refuse('redirects');
  const { followed = 0, maxRedirects = 5 } = options;
  if (
    !Number.isSafeInteger(followed) ||
    followed < 0 ||
    !Number.isSafeInteger(maxRedirects) ||
    followed >= maxRedirects
  )
    return refuse('redirects');
  const raw = location;
  if (typeof raw !== 'string' || !raw || raw.length > 4096 || REPAIRABLE.test(raw))
    return refuse('name');
  const scheme = SCHEME.exec(raw)?.[1]?.toLowerCase();
  if (scheme && scheme !== 'http' && scheme !== 'https') return refuse('scheme');
  if (scheme && !raw.slice(scheme.length + 1).startsWith('//')) return refuse('name');

  // A host the header spells out is read as typed, before any parser sees it.
  const hosted = HOSTED.exec(raw);
  if (hosted) parseHost(rawAuthority(hosted[2] ?? '').host);

  let current: URL;
  let target: URL;
  try {
    current = new URL(currentUrl);
    target = new URL(raw, current);
  } catch {
    return refuse('name');
  }
  if (current.username || current.password) return refuse('name');
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return refuse('scheme');
  if (current.protocol === 'https:' && target.protocol === 'http:' && options.allowHttp !== true)
    return refuse('scheme');

  const port = target.port ? Number(target.port) : target.protocol === 'https:' ? 443 : 80;
  const connectTo = await resolveGuarded(target.hostname, port, options);
  const hostHeader = target.port ? `${connectTo.hostHeader}:${target.port}` : connectTo.hostHeader;
  return { url: target, connectTo: { ...connectTo, hostHeader } };
}
