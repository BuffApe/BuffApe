// A fake API for the wired screens: it answers by route definition, refuses a request whose
// params or body the route's schema refuses, and checks every answer against the route's response.
import type { RouteDef } from '@buffcore/contracts';
import { getMe, type Me } from '@buffcore/contracts/identity';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createAppShell } from '../src/shell.tsx';

export const ACCOUNT = '01928c6e-0000-7000-8000-00000000a001';
export const ME_ID = '01928c6e-0000-7000-8000-000000000002';

export const ME: Me = {
  user: {
    id: ME_ID,
    name: 'Ana Example',
    email: 'ana@example.test',
    emailVerified: true,
    locale: 'en',
    twoFactorEnabled: false,
  },
  operator: null,
  accounts: [{ id: ACCOUNT, displayId: 'A-1', role: 'owner', isPrimary: true }],
};

export interface Answer {
  status?: number;
  body: unknown;
}
type Handler = (req: { params: Record<string, string>; body: unknown }) => Answer;

export interface Call {
  route: RouteDef;
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
}

const pattern = (path: string) =>
  new RegExp(`^${path.replace(/:(\w+)/g, (_, name: string) => `(?<${name}>[^/]+)`)}$`);

/**
 * `routes`: each route this screen may call, and how it answers; `GET /v1/me` answers `ME` unless
 * given. `raw`: answers by "METHOD path" for what isn't a route (a download, sign-out).
 */
export function routeApi(routes: [RouteDef, Handler][], raw: Record<string, () => Response> = {}) {
  const calls: Call[] = [];
  const all: [RouteDef, Handler][] = [...routes, [getMe, () => ({ body: ME })]];
  const fetch = (async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? 'GET';
    const rawAnswer = raw[`${method} ${pathname}`];
    if (rawAnswer) return rawAnswer();
    // The shell's own events and error reports.
    if (pathname === '/v1/events' || pathname === '/v1/errors') return new Response('{"ok":true}');
    const hit = all.find(([r]) => r.method === method && pattern(r.path).test(pathname));
    if (!hit) throw new Error(`No route answers ${method} ${pathname}`);
    const [route, handler] = hit;
    const params = { ...pattern(route.path).exec(pathname)?.groups };
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    route.params?.parse(params);
    route.body?.parse(body);
    calls.push({ route, params, query: Object.fromEntries(searchParams), body });
    const answer = handler({ params, body });
    const status = answer.status ?? 200;
    if (status < 300) route.response.parse(answer.body);
    return new Response(JSON.stringify(answer.body), { status });
  }) as unknown as typeof globalThis.fetch;
  const called = (route: RouteDef) => calls.filter((c) => c.route === route);
  return { fetch, calls, called };
}

/** Show `ui` inside the app shell, signed in as `ME`, against the fake API. */
export function showScreen(
  api: { fetch: typeof globalThis.fetch },
  ui: ReactNode,
  options: { dev?: boolean; locales?: string[] } = {},
) {
  const { AppShell } = createAppShell({
    api: { baseUrl: 'http://api.test', fetch: api.fetch },
    product: { name: 'test', locales: options.locales ?? ['en', 'es'] },
    dev: options.dev ?? true,
  });
  return render(<AppShell>{ui}</AppShell>);
}

/** A refusal in the one error shape. */
export const refusal = (status: number, code: string): Answer => ({
  status,
  body: { code, messageKey: `test.${code}` },
});
