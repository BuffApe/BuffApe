// The workbench's page and JSON API: local Host/token guards, or the host's sign-in per request.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { PlannedChange } from '@buffcore/admin-shell/workbench';
import { workbenchApi } from '@buffcore/contracts/workbench';
import { GitBusy } from '../git-safety.ts';
import { migrationRoute } from '../migrate-create-protocol.ts';
import { MilestoneVersionsPending } from '../prototype/milestone-key.ts';
import type { HostApproval } from './approval-authority.ts';
import { studioMark } from './brand-mark.ts';
import { registerHostLaunched } from './chat/host-launched.ts';
import { scrubLaunchIds } from './chat/launch-ids.ts';
import type { TurnMigrations } from './chat/migration-turn.ts';
import { exchangeCode, type LocalCode } from './code.ts';
import type { CommandSpec } from './commands.ts';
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
import { type HostPageOptions, pageChunk, pageHtml } from './page.ts';
import { localStudioOrigin } from './prototype-origin.ts';
import { type ImageType, matchRoute, sendPng, type UiRoute } from './routes.ts';
import type { Runner } from './runner.ts';
import { coreRoutes } from './server-core.ts';
import { checkedUiOptions } from './server-options.ts';
import { localListener, migrationSignal, requestContext } from './server-request.ts';
import { runnerKey, snapshotRunners } from './snapshot-runners.ts';
import type { Stack } from './stack.ts';
import { studioT } from './studio-messages.ts';

export type { Machine, Right, Viewer } from '@buffcore/contracts/workbench';
export type { ApprovalArtifact, HostApproval, HostApprovalAnswer } from './approval-authority.ts';
export { FreshLooks } from './chat/fresh.ts';
export { freshRoutes } from './chat/fresh-routes.ts';
export { chatRoutes } from './chat/routes.ts';
export { ChatEngine, type ChatEngineOptions } from './chat/turn.ts';
export type { HostLevel, SignIn, UiIdentity } from './host.ts';
export type { HostSave, HostSaveAnswer, HostSaveInput } from './host-save.ts';
export type { HostMerge, HostMergeAnswer, HostMergeInput } from './merge-authority.ts';
export {
  type HostMergeSettled,
  type HostMergeSettlement,
  settleHostMerge,
} from './merge-settle.ts';
export type { AnswerResult, HostOutside, HostOutsideReadInput } from './outside.ts';
export { pageChunk, pageScript } from './page.ts';
export { readProductPlan } from './product-plan.ts';
export type { UiAnswer, UiRequest, UiRoute } from './routes.ts';
export { type AgentTurn, Runner, type Start } from './runner.ts';
export { coreRoutes, stateAccess } from './server-core.ts';
export { listenLocal } from './server-request.ts';
export type { DiagnosticRun, StoredRuns } from './snapshot-diagnostics.ts';
export { recordPrototypeRun, runPrototypeSnapshot } from './snapshot-runners.ts';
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

export interface UiServerOptions extends SaveConfiguration, OutsideConfiguration, HostPageOptions {
  turnMigrations?: TurnMigrations;
  snapshotLimits?: CommandSpec['limits'];
  /** A full studio snapshot passed: the studio starts the critique as a fresh turn. */
  onFullSnapshot?: (source: { change: string; checkout: string }, report?: string) => void;
  /** Required for local use; ignored when the host supplies signIn. */
  token?: string;
  /** Local recovery only; ignored completely in hosted mode. */
  code?: LocalCode;
  signIn?: SignIn;
  level?: HostLevel;
  approval?: HostApproval;
  merge?: HostMerge;
  mergeTimeoutMs?: number;
  /** Host-owned isolation boundary; never inferred from product inputs. */
  contained?: boolean;
  /**
   * The host's own trusted launcher starts the agent's turns: they launch as in 0.8.41, with no
   * per-turn settings, MCP config, permission prompt tool or socket, and the host applies the
   * limits (chat/host-launched.ts). For the product folder of `runner.cwd`, which it needs; one
   * mode per folder, so the last server created for a folder decides it. Off by default.
   */
  hostLaunched?: boolean;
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
const json = (res: ServerResponse, status: number, body: unknown, type?: ImageType) =>
  Buffer.isBuffer(body)
    ? sendPng(res, status, body, type)
    : send(res, status, JSON.stringify(body));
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
      if (res.headersSent) return;
      // A studio git call held while an agent's turn changed git's settings: busy, not refused.
      if (error instanceof GitBusy) json(res, 409, { error: studioT('ui.gitBusy'), busy: true });
      else if (error instanceof MilestoneVersionsPending) json(res, 409, { error: error.message });
      else json(res, 400, { error: studioT('ui.request.invalid') });
    });
  });
  const key = options.runner.cwd ? runnerKey(options.runner.cwd) : undefined;
  server.on('listening', () => localListener(options, (server.address() as AddressInfo).port));
  // A browser opens spare connections it may never send a request on. close() ends those at once
  // (Node ends only the idle ones), so it never waits on them, and a server started again on the
  // same port answers the tab's next load.
  const unused = new Set<Socket>();
  server.on('connection', (socket) => {
    unused.add(socket);
    socket.once('close', () => unused.delete(socket));
  });
  server.on('request', (req) => unused.delete(req.socket));
  const close = server.close;
  server.close = function (callback) {
    shutdown.abort();
    const closing = close.call(this, callback);
    for (const socket of unused) socket.destroy();
    return closing;
  };
  if (key) snapshotRunners.set(key, options.runner);
  const launcher = key ? registerHostLaunched(key, options.hostLaunched === true) : () => {};
  server.once('close', () => {
    shutdown.abort();
    launcher();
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
    return json(res, answer.status, answer.body, answer.type);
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
      pageHtml(options.product, options.hostParts, !options.signIn, options.theme),
      'text/html',
      headers,
    );
  }
  if (req.method === 'GET' && path === '/page.js')
    return send(res, 200, await script(), 'text/javascript');
  const chunk = path.startsWith('/chunks/') ? await pageChunk(path.slice(8)) : undefined;
  if (req.method === 'GET' && chunk !== undefined) return send(res, 200, chunk, 'text/javascript');
  if (req.method === 'GET' && (await studioFont(path, res))) return;
  if (req.method === 'GET' && (await studioMark(path, res))) return;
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
  return json(res, answer.status, answer.body, answer.type);
}
