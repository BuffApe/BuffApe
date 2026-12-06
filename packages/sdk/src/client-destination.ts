import { ACCOUNT_HEADER } from '@buffcore/contracts';
import { DEVICE_HEADER, PROFILE_HEADER } from '@buffcore/contracts/devices';
import type { ClientOptions, DeviceHeaders } from './client.ts';

const UNSCOPED_PATH =
  /^\/(?:health|v1\/(?:auth|sign-up|sign-in|devices?|legal|errors|events|maintenance))(?:\/|$)/;

const prefixOf = (url: URL) => url.pathname.replace(/\/+$/, '');

function under(url: URL, base: URL): boolean {
  const prefix = prefixOf(base);
  return (
    url.origin === base.origin && (url.pathname === prefix || url.pathname.startsWith(`${prefix}/`))
  );
}

/** A query's set values as `?a=1&b=2`, or nothing. */
export function queryString(query: Record<string, unknown> | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== null) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Resolve the URL before signing it and keep the account header on the API origin. */
export function clientDestination(options: ClientOptions) {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const browser = globalThis as typeof globalThis & { location?: { href: string } };
  const apiUrl = () => new URL(options.baseUrl, browser.location?.href);

  async function headers(json: boolean, device: DeviceHeaders | null) {
    const h: Record<string, string> = { ...options.headers };
    if (json) h['content-type'] = 'application/json';
    const language = options.getLocale?.();
    if (language) h['accept-language'] = language;
    const screen = options.getScreen?.();
    if (screen) h['x-ape-screen'] = screen;
    if (device) {
      h[DEVICE_HEADER] = device.secret;
      if (device.profileId) h[PROFILE_HEADER] = device.profileId;
    } else {
      const token = await options.getToken?.();
      if (token) h.authorization = `Bearer ${token}`;
    }
    return h;
  }

  function resolve(path: string): URL {
    const api = apiUrl();
    const relative = path.startsWith('/') && !path.startsWith('//') ? path.slice(1) : path;
    const url = new URL(relative, `${api.origin}${prefixOf(api)}/`);
    if (!under(url, api) && !options.services?.some((service) => under(url, new URL(service)))) {
      throw new Error(`Not the API or one of the product's services: ${path}`);
    }
    return url;
  }

  function send(url: URL, init: RequestInit, unscoped: boolean): Promise<Response> {
    const api = apiUrl();
    const pathname = under(url, api) ? url.pathname.slice(prefixOf(api).length) : url.pathname;
    const headers = new Headers(init.headers);
    const account = options.accountId ?? headers.get(ACCOUNT_HEADER);
    headers.delete(ACCOUNT_HEADER);
    if (
      account !== null &&
      !unscoped &&
      url.origin === api.origin &&
      !UNSCOPED_PATH.test(pathname)
    ) {
      headers.set(ACCOUNT_HEADER, account);
      // Fetch may forward custom headers across redirects. Stop before the next request.
      init = { ...init, redirect: 'error' };
    }
    return doFetch(url.href, { ...init, headers: Object.fromEntries(headers) });
  }

  return { headers, resolve, send };
}
