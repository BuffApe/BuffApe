// The workbench's page and JSON API: local Host/token guards, or the host's sign-in per request.
import { existsSync, realpathSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import type { CommandRun, PlannedChange } from '@buffcore/admin-shell/workbench';
import { type HostPartSources, workbenchApi } from '@buffcore/contracts/workbench';
import { migrationRoute } from '../migrate-create-protocol.ts';
import { MilestoneVersionsPending } from '../prototype/milestone-key.ts';
import { snapshotsDir } from '../prototype/report.ts';
import { cleanSnapshotChild } from '../prototype/snapshot-storage.ts';
import type { HostApproval } from './approval-authority.ts';
import { scrubLaunchIds } from './chat/launch-ids.ts';
import type { TurnMigrations } from './chat/migration-turn.ts';
import { exchangeCode, type LocalCode } from './code.ts';
import { type CommandSpec, commandFor } from './commands.ts';
import { studioFont } from './fonts.ts';
import { allowedHost, allowedToken } from './guard.ts';
import {
  denied,
  type HostLevel,
  hostT,
  localIdentity,
  requestRefusal,
  routeRight,
  type SignIn,
  signedIn,
} from './host.ts';
import type { SaveConfiguration } from './host-save.ts';
import type { HostMerge } from './merge-authority.ts';
import type { OutsideConfiguration } from './outside.ts';
import { pageHtml } from './page.ts';
import { localStudioOrigin } from './prototype-origin.ts';
import { matchRoute, sendPng, type UiRoute } from './routes.ts';
import type { Runner } from './runner.ts';
import { coreRoutes } from './server-core.ts';
import { checkedUiOptions } from './server-options.ts';
import { localListener, migrationSignal, requestContext } from './server-request.ts';
import { captureRecordedRun, type DiagnosticRun } from './snapshot-diagnostics.ts';
import type { Stack } from './stack.ts';
import { studioT } from './studio-messages.ts';

export type { Machine, Right, Viewer } from '@buffcore/contracts/workbench';
export type { ApprovalArtifact, HostApproval, HostApprovalAnswer } from './approval-authority.ts';
export { chatRoutes } from './chat/routes.ts';
export { ChatEngine, type ChatEngineOptions } from './chat/turn.ts';
export type { HostLevel, SignIn, UiIdentity } from './host.ts';
export type { HostSave, HostSaveAnswer, HostSaveInput } from './host-save.ts';
export type { HostMerge, HostMergeAnswer, HostMergeInput } from './merge-authority.ts';
export type { AnswerResult, HostOutside, HostOutsideReadInput } from './outside.ts';
export { pageScript } from './page.ts';
export { readProductPlan } from './product-plan.ts';
export type { UiAnswer, UiRequest, UiRoute } from './routes.ts';
export { type AgentTurn, Runner, type Start } from './runner.ts';
export { coreRoutes, stateAccess } from './server-core.ts';
export { listenLocal } from './server-request.ts';
export type { DiagnosticRun, StoredRuns } from './snapshot-diagnostics.ts';
export { diagnosticsView, runView, visibleRuns } from './snapshot-view.ts';
export { Stack } from './stack.ts';
export { studioRoutes } from './studio-routes.ts';
export { studioState } from './studio-state.ts';

/** What the product holds that the page lists: its plan's changes and its seed scenarios. */
export interface Plan {
  changes: readonly PlannedChange[];
  seeds: readonly string[];
  /** The product has `prototype/home.tsx`. */
  prototypeHome: boolean;
}

export interface UiServerOptions extends SaveConfiguration, OutsideConfiguration {
  turnMigrations?: TurnMigrations;
  snapshotLimits?: CommandSpec['limits'];
  /** Required for local use; ignored when the host supplies signIn. */
  token?: string;
  /** Local recovery only; ignored completely in hosted mode. */
  code?: LocalCode;
  signIn?: SignIn;
  level?: HostLevel;
  approval?: HostApproval;
  merge?: HostMerge;
  mergeTimeoutMs?: number;
  /** Trusted modules served by the host, at five existing places. Requires signIn. */
  hostParts?: HostPartSources;
  /** Host-owned isolation boundary; never inferred from product inputs. */
  contained?: boolean;
  product: string;
  script: () => Promise<string>;
  stack: Stack;
  runner: Runner;
  plan: () => Plan;
  /** Refresh the local cache for an unknown run id; hosts re-read their own plan by default. */
  refreshPlan?: () => Promise<Plan>;
  /** More of the API: each part of the workbench adds its routes (routes.ts). */
  routes?: readonly UiRoute[];
}
const LOCAL_PAGE_HEADERS = {
  'content-security-policy': "frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};
const snapshotRunners = new Map<string, Runner>();
const runnerKey = (root: string) => (existsSync(root) ? realpathSync.native(root) : resolve(root));
type DiagnosticId =
  | 'snapshot'
  | 'post-merge'
  | `snapshot:${string}`
  | `post-merge:${string}`
  | `snapshot-check:${string}`
  | `compare:${string}`;
export function recordPrototypeRun<T extends string>(
  root: string,
  id: T,
  run?: T extends DiagnosticId ? DiagnosticRun : CommandRun | DiagnosticRun,
): void {
  snapshotRunners.get(runnerKey(root))?.record(id, run);
}

/** Autopilot starts its own fresh run on the same runner as the person's Snapshot command. */
export function runPrototypeSnapshot(
  root: string,
  signal?: AbortSignal,
  id = 'snapshot',
  options?: {
    cwd: string;
    scenes?: readonly string[];
    commit?: string;
    command?: string;
    json?: boolean;
    limits?: CommandSpec['limits'];
    snapshotRunId?: string;
    /** Keep only the problems the result lists, not the progress lines the tool printed. */
    listedOnly?: boolean;
    onSnapshotProgress?: CommandSpec['onSnapshotProgress'];
  },
): Promise<DiagnosticRun | undefined> {
  const runner = snapshotRunners.get(runnerKey(root));
  const spec = options?.command
    ? { program: 'shell' as const, args: [options.command], json: options.json ?? false }
    : commandFor('snapshot', { seeds: [], changes: [], scenes: options?.scenes });
  if (!runner || !spec) return Promise.resolve(undefined);
  const child = options
    ? {
        ...spec,
        cwd: options.cwd,
        validationCommit: options.commit,
        limits: options.limits,
        onSnapshotProgress: options.onSnapshotProgress,
        ...(options.snapshotRunId ? { snapshotRunId: options.snapshotRunId } : {}),
      }
    : spec;
  return new Promise((resolve) => {
    const finish = async () => {
      const run = runner.all()[id];
      if (options?.snapshotRunId) {
        // Leftover folders are tidied here, not judged: a child that published its whole snapshot
        // passed, and a folder that cannot be removed now is removed by the next recovery.
        await cleanSnapshotChild(snapshotsDir(options.cwd), options.snapshotRunId).catch(() => {});
      }
      resolve(run ? captureRecordedRun(options?.cwd ?? root, run) : undefined);
    };
    const started = runner.run(id, child, finish, signal);
    if (!started) resolve(undefined);
  });
}

function send(
  res: ServerResponse,
  status: number,
  body: string,
  type = 'application/json',
  extra: Record<string, string> = {},
) {
  res.writeHead(status, {
    'content-type': `${type}; charset=utf-8`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extra,
  });
  res.end(scrubLaunchIds(body));
}
const json = (res: ServerResponse, status: number, body: unknown) =>
  Buffer.isBuffer(body) ? sendPng(res, status, body) : send(res, status, JSON.stringify(body));
/** The server, not yet listening. Local callers use listenLocal; a host owns its listener. */
export function createUiServer(input: UiServerOptions): Server {
  const options = checkedUiOptions(input);
  // close() stops a running snapshot at once, not when the last open request ends.
  const shutdown = new AbortController();
  const routes = [...coreRoutes(options, shutdown.signal), ...(options.routes ?? [])];
  let script: Promise<string> | null = null;
  const server = createServer((req, res) => {
    const port = (server.address() as AddressInfo).port;
    void handleRequest(
      options,
      routes,
      req,
      res,
      port,
      () => (script ??= options.script()),
      shutdown.signal,
    ).catch((error) => {
      if (!res.headersSent)
        error instanceof MilestoneVersionsPending
          ? json(res, 409, { error: error.message })
          : json(res, 400, { error: studioT('ui.request.invalid') });
    });
  });
  const key = options.runner.cwd ? runnerKey(options.runner.cwd) : undefined;
  server.on('listening', () => localListener(options, (server.address() as AddressInfo).port));
  const close = server.close;
  server.close = function (callback) {
    shutdown.abort();
    return close.call(this, callback);
  };
  if (key) snapshotRunners.set(key, options.runner);
  server.once('close', () => {
    shutdown.abort();
    if (key && snapshotRunners.get(key) === options.runner) snapshotRunners.delete(key);
  });
  return server;
}

// Nothing frames the local studio, so no other page can frame it to catch the code (U18).
async function handleRequest(
  options: UiServerOptions,
  routes: UiRoute[],
  req: IncomingMessage,
  res: ServerResponse,
  port: number,
  script: () => Promise<string>,
  shutdown: AbortSignal,
) {
  if (
    !options.signIn &&
    (req.headersDistinct.host?.length !== 1 ||
      !allowedHost(req.headers.host, port) ||
      (req.headers.origin !== undefined && req.headers.origin !== `http://${req.headers.host}`))
  )
    return json(res, 403, { error: studioT('ui.address.local') });
  const { pathname: path, search } = new URL(req.url ?? '/', 'http://workbench');
  if (!options.signIn && path === migrationRoute && options.turnMigrations) {
    const answer = await options.turnMigrations.request(req, migrationSignal(res, shutdown));
    return json(res, answer.status, answer.body);
  }
  if (req.method === 'GET' && path === '/') {
    const headers = options.signIn ? {} : LOCAL_PAGE_HEADERS;
    if (!options.signIn && req.headers.host?.startsWith('localhost'))
      return send(res, 307, '', 'text/plain', {
        ...headers,
        location: `${localStudioOrigin(port)}/${search}`,
      });
    return send(
      res,
      200,
      pageHtml(options.product, options.hostParts, !options.signIn),
      'text/html',
      headers,
    );
  }
  if (req.method === 'GET' && path === '/page.js')
    return send(res, 200, await script(), 'text/javascript');
  if (req.method === 'GET' && (await studioFont(path, res))) return;
  if (!path.startsWith('/api/')) return json(res, 404, { error: 'Not found.' });
  if (path === workbenchApi.code) {
    if (options.signIn || !options.code || !options.token)
      return json(res, 404, { error: 'Not found.' });
    const answer = await exchangeCode(req, options.code, port, options.token);
    return json(res, answer.status, answer.body);
  }
  if (
    !options.signIn &&
    (!options.token || !allowedToken(req.headers[workbenchApi.tokenHeader], options.token))
  )
    return json(res, 403, {
      reason: 'local-token',
      error: "Open the address ape ui printed: it carries this run's token.",
    });
  return handleApi(options, routes, req, res, path, shutdown);
}

async function handleApi(
  options: UiServerOptions,
  routes: UiRoute[],
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  shutdown: AbortSignal,
) {
  const identity = options.signIn ? await signedIn(options.signIn, req) : localIdentity();
  if (!identity) return json(res, 401, { error: hostT('ui.host.signIn') });
  const found = matchRoute(routes, req.method, path);
  if (!found) return json(res, 404, { error: 'Not found.' });
  const request = requestContext(options, req, found.params, identity, shutdown);
  const refusal =
    requestRefusal(found.route, request) ??
    denied(identity.viewer, await routeRight(found.route, request));
  const answer = refusal ?? (await found.route.handle(request));
  return json(res, answer.status, answer.body);
}
