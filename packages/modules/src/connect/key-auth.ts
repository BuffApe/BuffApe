import {
  API_KEY_HEADER,
  type ApiKeyKind,
  GATEWAY_PATH,
  KEY_PREFIXES,
  MEMBER_KEY_PREFIX,
} from '@buffcore/contracts/connect';
import { type Actor, type App, AppError, type Ctx, checkAccess, forbidden } from '@buffcore/server';
import { IDENTITY_SQL } from '../identity/index.ts';
import { carriedRoles, hashKey } from './api-keys.ts';
import { intakeActor } from './intake-keys.ts';
import { MACHINE, MACHINE_KEY_HEADER, MACHINE_KEY_PREFIX, machineActor } from './machine-keys.ts';
import { memberKeyIsLive, memberOfKey } from './member-keys.ts';

/**
 * Who is behind a key (the `server.authenticate` hook). An API key comes in `x-api-key` and signs
 * the request in as a `client` with the roles it carries, through the machine door `api-key`. A
 * gateway key comes as `Authorization: Bearer`, and only the gateway's routes take it; it reaches
 * nothing else, and an API key never reaches the gateway. A machine key comes in `x-machine-key`
 * alone and signs the request in as its account's `machine`, within its part; it is no other
 * kind of key, and no other key is one. Every lookup is by the key's hash, so the key itself
 * reaches no query, log or error report.
 */

/**
 * A key that doesn't work here: unknown, revoked or expired, carrying nothing its operator still
 * holds, or for the other door. One answer for all, so it tells a guesser nothing.
 */
export const keyInvalid = new AppError({
  code: 'api_key_invalid',
  status: 401,
  messageKey: 'connect.errors.apiKeyInvalid',
});

/** Actors signed in with a gateway key: only the gateway's routes see them (`gatewayKeyOf`). */
const gatewayActors = new WeakSet<Actor>();

/** The gateway key behind this actor, by ID; undefined for anyone else, whom the gateway refuses. */
export const gatewayKeyOf = (actor: Actor | null): string | undefined =>
  actor && gatewayActors.has(actor) ? actor.id : undefined;

const bearerToken = (header: string | string[] | undefined) =>
  typeof header === 'string' ? /^Bearer\s+(\S+)\s*$/i.exec(header)?.[1] : undefined;

/**
 * A live key of this kind by its hash, refused unless it carries what it needs. `last_used_at`
 * moves at most once a minute, so a busy key doesn't write on every request.
 */
async function liveKey(app: App, kind: ApiKeyKind, key: string | string[]) {
  if (typeof key !== 'string' || key.length > 200) throw keyInvalid;
  const em = app.orm.em.fork();
  const [row] = await em.execute<
    { id: string; roles: string[]; operator_roles: string[]; stale: boolean }[]
  >(
    `select k.id, k.roles, o.roles as operator_roles,
       (k.last_used_at is null or k.last_used_at < now() - interval '1 minute') as stale
     from api_keys k join ${IDENTITY_SQL.activeOperators} o on o.user_id = k.operator_id
     where k.key_hash = ? and k.kind = ? and k.revoked_at is null and k.expires_at > now()`,
    [hashKey(key), kind],
  );
  const roles = row ? carriedRoles(kind, row.roles, row.operator_roles) : null;
  if (!row || !roles) throw keyInvalid;
  if (row.stale)
    await em.execute('update api_keys set last_used_at = now() where id = ?', [row.id]);
  return { id: row.id, roles };
}

/**
 * The machine a live machine key is for: not revoked or expired, and its account live (not
 * waiting to be deleted). `last_used_at` moves as an API key's does.
 */
async function liveMachine(
  app: App,
  key: string | string[],
  path: string,
  method?: string,
  onGateway = false,
): Promise<Actor> {
  if (typeof key !== 'string' || !key.startsWith(MACHINE_KEY_PREFIX) || key.length > 200) {
    throw keyInvalid;
  }
  const em = app.orm.em.fork();
  const [row] = await em.execute<
    {
      id: string;
      account_id: string | null;
      extension: string | null;
      part_type: string;
      part_id: string;
      stale: boolean;
    }[]
  >(
    `select k.id, k.account_id, k.extension, k.part_type, k.part_id,
       (k.last_used_at is null or k.last_used_at < now() - interval '1 minute') as stale
     from machine_keys k left join ${IDENTITY_SQL.liveAccounts} a on a.id = k.account_id
     where k.key_hash = ? and k.revoked_at is null and k.expires_at > now()
       and (a.id is not null or (k.account_id is null and k.extension is not null))`,
    [hashKey(key)],
  );
  if (!row) throw keyInvalid;
  if (onGateway) throw row.extension ? forbidden() : keyInvalid;
  const actor = row.extension
    ? intakeActor(row.id, row.extension, row.account_id)
    : machineActor(row.id, row.account_id as string, { type: row.part_type, id: row.part_id });
  const found = app.composition.intakeRoutes.get(`${method} ${path}`);
  if (row.extension || found) {
    if (!found || (row.extension && found.module !== row.extension)) throw forbidden();
    checkAccess(found.route, actor);
  }
  if (row.stale)
    await em.execute('update machine_keys set last_used_at = now() where id = ?', [row.id]);
  return actor;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The operator an API key acts for (identity's `actsFor`): its rights in an account are the key's,
 * never more than the roles it carries let through. Read by the key's ID, so a call a person
 * approved later, as the key, finds them too.
 */
export async function keyOperator(ctx: Ctx, actor: Actor): Promise<string | null> {
  const keyId = actor.via === 'api-key' ? actor.credentialId : undefined;
  if (!keyId || !UUID.test(keyId)) return null;
  const [row] = await ctx.em.execute<{ operator_id: string }[]>(
    'select operator_id from api_keys where id = ?',
    [keyId],
  );
  return row?.operator_id ?? null;
}

/** A machine key not revoked or expired, and its account live, as `liveMachine` reads it. */
async function machineKeyIsLive(ctx: Ctx, keyId: string): Promise<boolean> {
  if (!UUID.test(keyId)) return false;
  const rows = await ctx.em.execute(
    `select 1 from machine_keys k left join ${IDENTITY_SQL.liveAccounts} a on a.id = k.account_id
     where k.id = ? and k.revoked_at is null and k.expires_at > now()
       and (a.id is not null or (k.account_id is null and k.extension is not null))`,
    [keyId],
  );
  return rows.length > 0;
}

/**
 * Whether a key still works, as its check on a request reads it (the rules package's
 * `requesterLive`): an API key not revoked or expired, and its operator still active; with
 * `machine-keys` on, a machine's key not revoked or expired, and its account live. A call it
 * asked for runs, approved, only then (BC-D23). Undefined for anyone else, a `machine` with the
 * feature off included (a product's own kind, which its package answers for).
 */
export async function keyIsLive(
  ctx: Ctx,
  actor: Actor,
  { machineKeys = false }: { machineKeys?: boolean } = {},
): Promise<boolean | undefined> {
  if (actor.kind === MACHINE) return machineKeys ? machineKeyIsLive(ctx, actor.id) : undefined;
  if (actor.via !== 'api-key') return undefined;
  const keyId = actor.credentialId ?? '';
  if (actor.kind === 'member') return memberKeyIsLive(ctx, keyId);
  if (!UUID.test(keyId)) return false;
  const rows = await ctx.em.execute(
    `select 1 from api_keys k join ${IDENTITY_SQL.activeOperators} o on o.user_id = k.operator_id
     where k.id = ? and k.revoked_at is null and k.expires_at > now()`,
    [keyId],
  );
  return rows.length > 0;
}

/** A `client` through the machine door `api-key`: its rate limit and audit rows name the key. */
const clientOf = (id: string, roles: string[]): Actor => ({
  kind: 'client',
  id,
  roles,
  via: 'api-key',
  credentialId: id,
});

async function authenticateGateway(
  app: App,
  apiKey: string | string[] | undefined,
  machineKey: string | string[] | undefined,
  bearer: string | undefined,
): Promise<Actor | null> {
  if (apiKey !== undefined || machineKey !== undefined) throw keyInvalid;
  if (bearer === undefined) return null;
  if (!app.product.features.includes('ai-gateway')) throw keyInvalid;
  const { id } = await liveKey(app, 'gateway', bearer);
  const actor = clientOf(id, []);
  gatewayActors.add(actor);
  return actor;
}

export async function authenticateKey(
  request: {
    headers: Record<string, string | string[] | undefined>;
    method?: string;
    /** Fastify's matched route: its pattern, never the raw URL a caller could shape. */
    routeOptions?: { url?: string | undefined };
  },
  app: App,
  /** `machine-keys` on (`connectModule({ machineKeys })`); off, `x-machine-key` isn't read. */
  { machineKeys = false }: { machineKeys?: boolean } = {},
): Promise<Actor | null> {
  const route = request.routeOptions?.url ?? '';
  const onGateway = route === GATEWAY_PATH || route.startsWith(`${GATEWAY_PATH}/`);
  const apiKey = request.headers[API_KEY_HEADER];
  const machineKey = machineKeys ? request.headers[MACHINE_KEY_HEADER] : undefined;
  const bearer = bearerToken(request.headers.authorization);
  const on = (feature: 'api-keys' | 'ai-gateway') => app.product.features.includes(feature);
  if (onGateway) {
    // A live intake credential is a forbidden scope here, just as on any other non-intake route.
    if (machineKey !== undefined && apiKey === undefined) {
      return liveMachine(app, machineKey, route, request.method, true);
    }
    return authenticateGateway(app, apiKey, machineKey, bearer);
  }
  const machineBearer = machineKeys && bearer?.startsWith(MACHINE_KEY_PREFIX);
  if (bearer?.startsWith(KEY_PREFIXES.gateway) || machineBearer) throw keyInvalid;
  if (machineKey !== undefined) {
    // One key a request: a machine key alone.
    if (apiKey !== undefined) throw keyInvalid;
    return liveMachine(app, machineKey, route, request.method);
  }
  if (apiKey === undefined) return null;
  // A member's own key (the user door): it signs in as them, in its account.
  if (typeof apiKey === 'string' && apiKey.startsWith(MEMBER_KEY_PREFIX)) {
    const member = await memberOfKey(app, apiKey);
    if (!member) throw keyInvalid;
    return member;
  }
  if (!on('api-keys')) throw keyInvalid;
  const { id, roles } = await liveKey(app, 'api', apiKey);
  return clientOf(id, roles);
}
