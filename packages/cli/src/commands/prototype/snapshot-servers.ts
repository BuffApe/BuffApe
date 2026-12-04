// The servers of one linked-worktree snapshot: the worktree's own admin and app, on ports the system
// gave this run, and a stand-in where the API would be. Nothing here is shared with another run.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { type Scene, SURFACES, type Surface } from '@buffcore/config';
import { uiFolder } from '../../project.ts';
import { stopTree } from '../ui/runner.ts';
import { accessDenied } from './access-denied.ts';
import { t } from './messages.ts';
import type { Run } from './scene.ts';
import type { RunAddresses, SnapshotEnvironment } from './snapshot-env.ts';
import { type Owners, portOwner, systemOwners } from './snapshot-owners.ts';
import { serverDown } from './snapshot-recovery.ts';
import { SnapshotAccessRefused, SnapshotRefused } from './snapshot-refused.ts';
import {
  forgetServers,
  processTable,
  reapServers,
  recordServers,
  serverTrees,
} from './snapshot-server-record.ts';
import { gitFolders } from './snapshot-slots.ts';

/** A cold Metro start is the slow one. */
const READY_MS = 180_000;
/** How often the servers' trees are recorded again while they start. */
const STARTING_MS = 2_000;
const LOOPBACK = '127.0.0.1';

/** A port the system gave, held open until `close`. */
interface Held {
  port: number;
  close(): Promise<void>;
}
export type Listen = () => Promise<Held>;
const portFailure = (error: unknown) =>
  accessDenied(error)
    ? new SnapshotAccessRefused('prototype.portAccess')
    : new SnapshotRefused(t('prototype.noFreePort'));

const listenOnFreePort: Listen = () =>
  new Promise((resolve, reject) => {
    const socket = createSocket();
    socket.once('error', reject);
    socket.listen({ port: 0, host: LOOPBACK, exclusive: true }, () => {
      const { port } = socket.address() as { port: number };
      resolve({ port, close: () => new Promise((done) => socket.close(() => done())) });
    });
  });

/** `count` distinct free ports, each asked of the system (port 0), never chosen or remembered. */
export async function freePorts(count: number, listen: Listen = listenOnFreePort) {
  const held: Held[] = [];
  try {
    for (let i = 0; i < count; i++) held.push(await listen());
    return held.map((one) => one.port);
  } catch (error) {
    throw portFailure(error);
  } finally {
    await Promise.all(held.map((one) => one.close()));
  }
}

/** Answers 503 to everything: a scene that calls the API draws its error, and says so. */
function standIn() {
  const server = createServer((_request, response) => {
    response.writeHead(503, { 'content-type': 'text/plain' }).end('No API in a worktree snapshot');
  });
  return new Promise<{ port: number; close(): Promise<void> }>((resolve, reject) => {
    server.once('error', (error) => reject(portFailure(error)));
    server.listen({ port: 0, host: LOOPBACK, exclusive: true }, () =>
      resolve({
        port: (server.address() as { port: number }).port,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      }),
    );
  });
}

/** The packages the servers run from: the pnpm lockfile and what its install left behind. */
function installFiles(root: string): string[] {
  for (let dir = root; ; dir = dirname(dir)) {
    const modules = join(dir, 'node_modules', '.modules.yaml');
    if (existsSync(modules)) {
      const lock = join(dir, 'pnpm-lock.yaml');
      return existsSync(lock) ? [lock, modules] : [modules];
    }
    if (existsSync(join(dir, '.git')) || dirname(dir) === dir)
      throw new SnapshotRefused(t('prototype.noInstall'));
  }
}
const bytes = (files: string[]) => files.map((file) => readFileSync(file).toString('base64'));

export interface Dependencies {
  owners?: Owners;
  listen?: Listen;
  readyMs?: number;
  /** Where the servers' processes are recorded; by default beside the worktree's snapshot lock. */
  record?: string | undefined;
}

/** The record beside the worktree's lock, or none outside Git. */
function recordFile(root: string) {
  try {
    return join(gitFolders(root).worktree, 'ape-snapshot-servers.json');
  } catch {
    return undefined;
  }
}

/** What the command asks of a run's servers. */
export interface SnapshotServers {
  /** Start the servers the scenes still to be drawn need; nothing starts when none are. */
  prepare(scenes: readonly Scene[]): Promise<void>;
  /** Throws when a server has ended or packages were installed since the start. */
  check(): void;
  /** Throws unless each server's port is still held by that server alone (asked of the system). */
  verify(): Promise<void>;
  /** Every server and its children gone, at once: the way out of a signal. */
  kill(): void;
  exit: NonNullable<Run['serverExit']>;
  stop(): Promise<void>;
}

export function snapshotServers(
  root: string,
  environment: SnapshotEnvironment,
  urls: Run['urls'],
  {
    owners = systemOwners,
    listen,
    readyMs = READY_MS,
    record = recordFile(root),
  }: Dependencies = {},
): SnapshotServers {
  let beat: ReturnType<typeof setInterval> | undefined;
  // Each server's whole tree, written again with the heartbeat: a hard kill cannot stop them.
  // One write at a time, in order: an older process table never replaces a newer one.
  let recording = Promise.resolve();
  let stopped = false;
  const write = async () => {
    if (!record || stopped) return;
    const roots = [...children.values()].flatMap((child) => (child.pid ? [child.pid] : []));
    const table = await processTable().catch(() => undefined);
    // Once stopped, the record is forgotten and stays so.
    if (table && !stopped) recordServers(record, serverTrees(table, roots));
  };
  const remember = () => (recording = recording.then(write, write));
  const children = new Map<string, ChildProcess>();
  const exits = new Map<string, { code?: number; signal?: string }>();
  let api: Awaited<ReturnType<typeof standIn>> | undefined;
  let addresses: RunAddresses | undefined;
  let ports: Record<'admin' | 'app', number> | undefined;
  let installed: string[] | undefined;
  let installFilesRead: string[] = [];
  let scenes: readonly Scene[] = [];
  const kill = () => {
    for (const child of children.values()) stopTree(child, process.platform !== 'win32', true);
  };

  const down = (server: string) => {
    const scene = scenes.find((one) => one.surface === server) ?? (scenes[0] as Scene);
    return serverDown(scene, server, { root, serverExit: (name) => exits.get(name) });
  };

  async function begin() {
    // The worktree's lock is held: what an earlier run recorded is left over from a hard kill.
    if (record) await reapServers(record, root).catch(() => {});
    installFilesRead = installFiles(root);
    installed = bytes(installFilesRead);
    api = await standIn();
    const [admin, app] = await freePorts(2, listen);
    ports = { admin: admin as number, app: app as number };
    addresses = {
      admin: `http://${LOOPBACK}:${ports.admin}`,
      app: `http://${LOOPBACK}:${ports.app}`,
      api: `http://${LOOPBACK}:${api.port}`,
    };
    Object.assign(urls, addresses);
    process.once('exit', kill);
  }

  function launch(surface: Extract<Surface, 'admin' | 'app'>) {
    const dir = uiFolder(root, surface);
    if (!dir) throw new SnapshotRefused(t('prototype.noSurfaceFolder', { server: surface }));
    const port = (ports as NonNullable<typeof ports>)[surface];
    // ape dev's commands: Vite must fail rather than move to another port.
    const command =
      surface === 'admin'
        ? `pnpm dev --port ${port} --strictPort --host ${LOOPBACK}`
        : `pnpm dev --port ${port}`;
    const child = spawn(command, {
      cwd: dir,
      shell: true,
      stdio: 'ignore',
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: environment.server(surface, addresses as RunAddresses),
    });
    child.once('error', () => exits.set(surface, {}));
    child.once('exit', (code, signal) =>
      exits.set(surface, {
        ...(code === null ? {} : { code }),
        ...(signal === null ? {} : { signal }),
      }),
    );
    children.set(surface, child);
  }

  async function ready(surface: Extract<Surface, 'admin' | 'app'>) {
    const child = children.get(surface) as ChildProcess;
    const url = (urls as Record<string, string>)[surface] as string;
    const until = performance.now() + readyMs;
    for (;;) {
      if (exits.has(surface)) throw down(surface);
      const up = await fetch(url, { signal: AbortSignal.timeout(1500) }).then(
        (res) => res.status < 500,
        () => false,
      );
      if (up) break;
      if (performance.now() > until)
        throw new SnapshotRefused(
          t('prototype.serverNotReady', { server: surface, minutes: Math.round(readyMs / 60_000) }),
        );
      await delay(250);
    }
    if (exits.has(surface)) throw down(surface);
    await owned(surface, child);
  }

  /** The port is this server's own; a lookup that failed says so, apart from a foreign listener. */
  async function owned(surface: Extract<Surface, 'admin' | 'app'>, child: ChildProcess) {
    const port = Number(new URL((urls as Record<string, string>)[surface] as string).port);
    const owner = child.pid ? await portOwner(port, child.pid, owners) : 'foreign';
    if (owner === 'ours') return;
    throw new SnapshotRefused(
      t(owner === 'failed' ? 'prototype.portLookupFailed' : 'prototype.portNotOurs', {
        server: surface,
      }),
    );
  }

  return {
    async prepare(drawing) {
      if (!drawing.length) return;
      scenes = drawing;
      // A scene on a surface the product does not have cannot be drawn.
      for (const scene of drawing)
        if (!uiFolder(root, scene.surface))
          throw new SnapshotRefused(t('prototype.noSurfaceFolder', { server: scene.surface }));
      if (!ports) await begin();
      // Both surfaces the product has: an admin scene can load the app's address and the other way round.
      const need = SURFACES.filter((surface) => !children.has(surface) && uiFolder(root, surface));
      for (const surface of need) launch(surface);
      // Recorded at once and every few seconds while they start (a kill during a cold start leaves
      // them too; a shell's children may not exist yet at once), then again when ready.
      await remember().catch(() => {});
      beat ??= setInterval(() => void remember().catch(() => {}), 60_000);
      beat.unref();
      const starting = setInterval(() => void remember().catch(() => {}), STARTING_MS);
      starting.unref();
      try {
        await Promise.all(need.map(ready));
      } finally {
        clearInterval(starting);
      }
      await remember().catch(() => {});
    },
    check() {
      for (const server of children.keys()) if (exits.has(server)) throw down(server);
      if (installed && bytes(installFilesRead).join() !== installed.join())
        throw new SnapshotRefused(t('prototype.installChanged'));
    },
    async verify() {
      const checks = await Promise.allSettled(
        [...children].map(([surface, child]) => owned(surface as 'admin' | 'app', child)),
      );
      for (const check of checks) if (check.status === 'rejected') throw check.reason;
    },
    kill,
    exit: (server) => exits.get(server),
    async stop() {
      stopped = true;
      process.removeListener('exit', kill);
      clearInterval(beat);
      for (const child of children.values()) stopTree(child, process.platform !== 'win32');
      if (record) forgetServers(record);
      await api?.close();
    },
  };
}
