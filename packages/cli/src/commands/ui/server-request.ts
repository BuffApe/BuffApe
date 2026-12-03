import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hostLaunched as isHostLaunched } from './chat/host-launched.ts';
import type { UiIdentity } from './host.ts';
import { localStudioOrigin } from './prototype-origin.ts';
import { bodyOf, type UiRequest } from './routes.ts';
import type { UiServerOptions } from './server.ts';

/** Local pages and coding turns use the bound address, including when port 0 was requested. */
export function localListener(options: UiServerOptions, port: number): void {
  if (options.signIn) return;
  options.stack.prototypeOrigin?.(localStudioOrigin(port));
  options.turnMigrations?.listen(port);
}

export function migrationSignal(res: ServerResponse, shutdown: AbortSignal): AbortSignal {
  const disconnected = new AbortController();
  res.once('close', () => disconnected.abort());
  return AbortSignal.any([shutdown, disconnected.signal, AbortSignal.timeout(65_000)]);
}

export function requestContext(
  options: UiServerOptions,
  req: IncomingMessage,
  params: Record<string, string>,
  identity: UiIdentity,
  shutdown: AbortSignal,
): UiRequest {
  let body: Promise<unknown> | undefined;
  const disconnected = new AbortController();
  req.once('aborted', () => disconnected.abort());
  // A host may pass a runner without a folder (or none): no folder is in the mode then.
  const folder = options.runner?.cwd;
  return {
    req,
    identity,
    hosted: Boolean(options.signIn),
    contained: options.contained === true,
    // On only while this server's product folder is in the mode (an empty runner folder never is).
    hostLaunched: folder ? isHostLaunched(folder) : false,
    ...(options.approval ? { approval: options.approval } : {}),
    ...(options.level?.where.trim() ? { level: options.level } : {}),
    save: options.save,
    saveTimeoutMs: options.saveTimeoutMs,
    mergeServer: true,
    merge: options.merge,
    mergeTimeoutMs: options.mergeTimeoutMs,
    outside: options.outside,
    signal: AbortSignal.any([shutdown, disconnected.signal]),
    stop: shutdown,
    params,
    body: (limit) => (body ??= bodyOf(req, limit)),
  };
}

/** Listen on this computer's loopback address only (0: any free port); resolves to the port. */
export function listenLocal(server: Server, port: number): Promise<number> {
  return new Promise((listening, failed) => {
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () => listening((server.address() as AddressInfo).port));
  });
}
