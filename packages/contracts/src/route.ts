import type { z } from 'zod';
import type { SensitiveKind } from './common.ts';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A business action: one function behind the admin button, the API, MCP and agents. */
export interface ActionMark {
  risk: 'low' | 'high';
  /** Never runs past "ask first" for any caller but a person in the admin console. */
  alwaysHuman?: boolean;
}

/**
 * A route, declared once and shared by server and client.
 * - `roles`: an admin route; the operator needs one of these roles (Owner always may).
 * - `access: 'public'`: no sign-in needed. Otherwise any signed-in person.
 * - `part`: it acts on a part of an account; the caller needs the right to it there.
 */
export interface RouteDef {
  method: HttpMethod;
  path: `/v1/${string}`;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  response: z.ZodType;
  access?: 'public' | 'signed-in';
  /** A signed-in person route independent of the acting account. */
  person?: true;
  roles?: readonly string[];
  /**
   * A tighter limit for this route alone, on top of the global one: `tries` per client address in
   * `seconds`, refused with 429 past that (`clientLimit`). For a public form, such as a sign-up.
   */
  limit?: { tries: number; seconds: number };
  /**
   * `sensitive-read`: opening it writes an audit row.
   * `none-for-machines`: a machine's successful call writes no automatic audit row;
   * a person's call is audited as before. Refused on actions and routes carrying sensitive kinds.
   */
  audit?: 'sensitive-read' | 'none-for-machines';
  action?: ActionMark;
  /**
   * The route's name, snake_case and unique in its module: `<verb>_<object>`, without the module's
   * own word (`publish_set` in `content`). Its key, `<module>.<name>`, names it at every door: the
   * audit row, rules and approvals, `runAction`, an agent's tool and the MCP tool
   * (`<module>_<name>`). Every route has one: the server refuses to start without it.
   */
  name: string;
  /**
   * Offered to machines (API keys, MCP clients) and agents (CONNECT.md); every other route is
   * closed to them. An offered write must be an action.
   */
  mcp?: true;
  /** An extension offer reviewed for a run acting on behalf of an account member. */
  flow?: true;
  /**
   * The sensitive kinds its input or output holds. Machines and agents reach it only when the
   * product lets every one of them out (`connect.allowOut` in `buffcore.config.ts`; none by default).
   * Extension offers for writes named `send` or `send_*` declare this explicitly, using `[]` if empty.
   */
  carries?: readonly SensitiveKind[];
  /** The response holds a secret (e.g. a token): never keep it to replay for an idempotency key. */
  noReplay?: true;
  /**
   * A preview (the admin's embedded app) may call this write too; it reads every route without
   * `roles` already. The handler keeps it to what the preview shows (`ctx.actor.preview`), as
   * `startSession` does. An admin route (`roles`) refuses a preview whatever this says.
   */
  preview?: true;
  /**
   * Actor kinds a package adds (identity's `actorKinds`) that may call this route, by name.
   * Closed by default: an added kind reaches only routes that name it, and public ones, and never
   * a route with `roles`.
   */
  actors?: readonly string[];
  /**
   * Only the kinds in `actors` may call it: the kernel's kinds (an operator, a member, a machine
   * door, an agent) are refused too, and `can` answers no for them.
   */
  actorsOnly?: true;
  /** An extension's intake: only machine keys scoped to that extension may enter as machines. */
  intake?: true;
  /**
   * The part of an account it acts on, named by one of its path parameters: `{ type: 'project',
   * param: 'projectId' }` (a package's part, which it declares to identity), or `{ type: 'account',
   * param: 'accountId' }` for the account itself. The caller then needs the right to its key there:
   * in their role in that account, or a right given to them on the account or on that part
   * (IDENTITY_ACCESS.md). Routes without a part follow the acting-account rule.
   */
  part?: { type: string; param: string };
  /**
   * What the route does, written for an AI that reads only this: the outcome, what to pass, what
   * comes back and when to use it (one to three sentences). Every route has one;
   * OpenAPI, the MCP tool and an agent's tool show it. Use at least 40 characters after trimming
   * and explain what the route does beyond its method and path.
   */
  description?: string;
  /**
   * Why machines and agents never reach this route, one line for the people who read the code
   * ("Signing in is a person's"). A route without `mcp` says why. Never shown to users.
   */
  closedBecause?: string;
}

export function route<const T extends RouteDef>(def: T): T {
  return def;
}

type Infer<S, Fallback = undefined> = S extends z.ZodType ? z.infer<S> : Fallback;
type Input<S> = S extends z.ZodType ? z.input<S> : undefined;

/** What a client sends: only the parts the route declares. */
export type RouteInput<R extends RouteDef> = (R['params'] extends z.ZodType
  ? { params: Input<R['params']> }
  : { params?: undefined }) &
  (R['query'] extends z.ZodType ? { query?: Input<R['query']> } : { query?: undefined }) &
  (R['body'] extends z.ZodType
    ? undefined extends Input<R['body']>
      ? { body?: Input<R['body']> }
      : { body: Input<R['body']> }
    : { body?: undefined });

/** What a handler receives after validation. */
export interface RouteRequest<R extends RouteDef> {
  params: Infer<R['params'], Record<string, never>>;
  query: Infer<R['query'], Record<string, never>>;
  body: Infer<R['body']>;
}

export type RouteOutput<R extends RouteDef> = z.infer<R['response']>;

/** Fill `:name` segments of a route path. */
export function fillPath(path: string, params: Record<string, unknown> = {}): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined || value === null) throw new Error(`Missing path parameter "${name}"`);
    return encodeURIComponent(String(value));
  });
}
