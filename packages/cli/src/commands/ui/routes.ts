// The workbench API as a table of routes (docs/plans/workbench-build.md): each part of the
// workbench adds its own file of routes, and the server matches a request's method and path after
// sign-in and rights checks. A `:name` segment takes one non-empty segment of the path.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Right } from '@buffcore/contracts/workbench';
import type { HostApproval } from './approval-authority.ts';
import type { HostLevel, UiIdentity } from './host.ts';
import type { SaveConfiguration } from './host-save.ts';
import type { MergeConfiguration } from './merge-authority.ts';
import type { OutsideConfiguration } from './outside.ts';

export interface UiRequest extends MergeConfiguration, SaveConfiguration, OutsideConfiguration {
  /** Set by the server for this request only. */
  identity?: UiIdentity;
  hosted?: boolean;
  readonly approval?: HostApproval;
  /** Supplied by createUiServer, never by a request body. */
  readonly level?: HostLevel;
  readonly mergeServer?: boolean;
  readonly signal?: AbortSignal;
  /** Only the studio closing: a closed connection does not stop a merge, whose answer is kept. */
  readonly stop?: AbortSignal;
  /** Supplied only by createUiServer, never by the request body or product. */
  readonly contained?: boolean;
  /** The host's launcher starts the turns; supplied only by createUiServer. */
  readonly hostLaunched?: boolean;
  req: IncomingMessage;
  /**
   * The path's `:name` segments, decoded: one may hold a `/` (from `%2F`), so a handler checks it
   * (against its schema) before it names a file or a record.
   */
  params: Readonly<Record<string, string>>;
  /** The JSON body, at most `limit` characters (10,000 by default); `{}` when empty. */
  body: (limit?: number) => Promise<unknown>;
}

/** The image types an answer's bytes may be sent as. */
export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/avif';

export interface UiAnswer {
  status: number;
  /** JSON; a Buffer is sent as an image, PNG unless `type` names another. */
  body: unknown;
  type?: ImageType;
}

/** An image answer (PNG by default): never cached or sniffed. */
export function sendPng(
  res: ServerResponse,
  status: number,
  png: Buffer,
  type: ImageType = 'image/png',
) {
  res.writeHead(status, {
    'content-type': type,
    'content-length': png.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(png);
}

export interface UiRoute {
  method: 'GET' | 'POST';
  path: `/api/${string}`;
  right?: Right;
  /** GETs are own-only unless explicitly readable or guarded by a read right. */
  readable?: true;
  /** Extra restriction for writes that belong only to the seat's own person. */
  own?: true;
  /** Local writes need Origin; hosted GETs need same-origin proof. All hosted POSTs need Origin. */
  origin?: true;
  handle: (request: UiRequest) => UiAnswer | Promise<UiAnswer>;
}

/** The route a method and path name, with its `:name` segments; undefined for none. */
export function matchRoute(
  routes: readonly UiRoute[],
  method: string | undefined,
  path: string,
): { route: UiRoute; params: Record<string, string> } | undefined {
  const parts = path.split('/');
  for (const route of routes) {
    const wanted = route.path.split('/');
    if (route.method !== method || wanted.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const fits = wanted.every((segment, i) => {
      const part = parts[i] ?? '';
      if (!segment.startsWith(':')) return segment === part;
      const value = decodeURIComponent(part);
      params[segment.slice(1)] = value;
      return value !== '';
    });
    if (fits) return { route, params };
  }
  return undefined;
}

/** A request's JSON body, refused past `limit` characters. */
export async function bodyOf(req: IncomingMessage, limit = 10_000): Promise<unknown> {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > limit) throw new Error('too large');
  }
  return JSON.parse(text || '{}');
}
