import type { IncomingMessage } from 'node:http';
import { userInfo } from 'node:os';
import { APPROVAL_KINDS } from '@buffcore/contracts/approvals';
import {
  type Machine,
  machineSchema,
  type Right,
  type Viewer,
  viewerSchema,
} from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { z } from 'zod';
import { canRead, type ReadRight } from './access.ts';
import { en } from './host.en.ts';
import { es } from './host.es.ts';
import type { UiAnswer, UiRequest, UiRoute } from './routes.ts';

export interface UiIdentity {
  viewer: Viewer;
  machine?: Machine;
  /** Opaque host identity, kept in memory and never sent to the page or agent. */
  subject?: string;
}
export type SignIn = (req: IncomingMessage) => Promise<UiIdentity | null>;
/** The host owns level changes; the workbench only names where to make them. */
export type HostLevel = Readonly<{ source: 'host'; where: string }>;
const messages = createI18n({ catalogs: [{ en, es }] });
export const hostT = (key: keyof typeof en, values?: Record<string, string>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );

export function levelElsewhere(control: HostLevel) {
  return {
    ok: false as const,
    code: 'level_elsewhere',
    error: hostT('ui.host.levelElsewhere', { where: control.where }),
  };
}

/** The person at the keyboard holds every right; local approvals still use their Git identity. */
export function localIdentity(): UiIdentity {
  const name = hostT('ui.host.machine');
  let viewerName = name;
  try {
    viewerName = userInfo().username;
  } catch {
    // Containers can have a uid without an entry in the system's user database.
  }
  return {
    viewer: { name: viewerName, role: 'owner', rights: 'all', own: true },
    machine: { name, short: name },
  };
}

/** Invalid or failed adapters never fall back to the local token or the previous viewer. */
export async function signedIn(signIn: SignIn, req: IncomingMessage): Promise<UiIdentity | null> {
  try {
    const identity = await signIn(req);
    if (!identity) return null;
    return {
      viewer: viewerSchema.parse(identity.viewer),
      ...(identity.machine ? { machine: machineSchema.parse(identity.machine) } : {}),
      ...(typeof identity.subject === 'string' ? { subject: identity.subject } : {}),
    };
  } catch {
    return null;
  }
}

const approvalKind = z.object({ kind: z.enum(APPROVAL_KINDS) });
const runId = z.object({ id: z.string() });
/** Shared endpoints select the action's right before their handlers can run it. */
export async function routeRight(route: UiRoute, request: UiRequest): Promise<Right | undefined> {
  if (route.method !== 'POST') return route.right;
  if (route.path === '/api/approve') {
    const { kind } = approvalKind.parse(await request.body());
    // The comp is the prototype's look: whoever approves prototypes approves it.
    if (kind === 'comp') return 'approve:prototype';
    return kind === 'places' ? 'approve:data' : `approve:${kind}`;
  }
  if (route.path === '/api/run') {
    const { id } = runId.parse(await request.body());
    const [command] = id.split(':', 1);
    if (command === 'deploy') return 'approve:release';
    if (command === 'server-setup') return 'settings';
    return 'build';
  }
  return route.right;
}

/** Writes retain their Origin guard; hosted code-running GETs also need same-origin proof. */
export function requestRefusal(
  route: Omit<UiRoute, 'handle'>,
  request: UiRequest,
): UiAnswer | null {
  if (route.method === 'GET') {
    const access =
      route.readable ?? (route.right?.startsWith('read:') ? (route.right as ReadRight) : 'own');
    if (access !== true && !canRead(request.identity?.viewer, access))
      return access === 'own' || !request.identity
        ? privateRefusal()
        : denied(request.identity.viewer, access);
    if (!route.origin || !request.hosted) return null;
  }
  const { host, origin } = request.req.headers;
  const ownOrigin =
    host && (origin === `http://${host}` || (request.hosted && origin === `https://${host}`));
  // Same-origin browser GETs omit Origin but send this browser-controlled Fetch Metadata.
  const browserRead =
    route.method === 'GET' && !origin && request.req.headers['sec-fetch-site'] === 'same-origin';
  if ((request.hosted || route.origin) && !ownOrigin && !browserRead)
    return { status: 403, body: { error: hostT('ui.host.origin') } };
  if (route.own && request.identity?.viewer.own !== true) return privateRefusal();
  if (request.hosted && !route.right)
    return { status: 403, body: { error: hostT('ui.host.closed') } };
  return null;
}

export function denied(viewer: Viewer, right: Right | undefined): UiAnswer | null {
  if (right?.startsWith('read:') && viewer.own === true) return null;
  if (!right || viewer.rights === 'all' || viewer.rights.includes(right)) return null;
  return { status: 403, body: { error: hostT('ui.host.right', { right }), right } };
}

function privateRefusal(): UiAnswer {
  return { status: 403, body: { error: hostT('ui.host.private') } };
}
