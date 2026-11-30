// The agent's HTTP API (README.md), on the LAN behind one bearer token: submit a job with its
// archive, read its state, its live log and its files, cancel it, and the machine's health.
import { execFile } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat, statfs } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { type Job, Store } from './jobs.ts';
import { readLog } from './log.ts';
import { decodeParams, HEADER, LIMITS, Refused } from './params.ts';
import { Queue } from './queue.ts';
import { type Spawn, spawnStep } from './spawn.ts';

export interface Health {
  ok: boolean;
  /** `xcodebuild -version`'s first line; `null` when Xcode doesn't answer. */
  xcode: string | null;
  freeGb: number;
}

/** Below this much free disk a build may not fit, so the agent isn't healthy. */
export const MIN_FREE_GB = 10;

export async function machineHealth(dir: string): Promise<Health> {
  const xcode = await new Promise<string | null>((resolve) =>
    execFile('xcodebuild', ['-version'], { timeout: 30_000 }, (error, out) =>
      resolve(error ? null : (out.split('\n')[0]?.trim() ?? null)),
    ),
  );
  const { bavail, bsize } = await statfs(dir);
  const freeGb = Math.floor((bavail * bsize) / 1e9);
  return { ok: xcode !== null && freeGb >= MIN_FREE_GB, xcode, freeGb };
}

const digest = (text: string) => createHash('sha256').update(text).digest();

/** The bearer token, compared in constant time (hashed first, so the lengths match too). */
export function authorized(header: string | undefined, token: string): boolean {
  const given = /^Bearer (\S+)$/.exec(header ?? '')?.[1] ?? '';
  return timingSafeEqual(digest(given), digest(token));
}

export interface AgentOptions {
  /** The data folder: `jobs/` goes in it. */
  dir: string;
  token: string;
  spawn?: Spawn;
  health?: (dir: string) => Promise<Health>;
  limitMinutes?: number;
}

export interface Agent {
  server: Server;
  store: Store;
  queue: Queue;
}

interface Context extends Agent {
  options: AgentOptions;
}

function send(res: ServerResponse, status: number, body: unknown, headers = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(text);
}

/** A job as the API answers it: its record and its place in line. */
const view = (c: Context, job: Job) => ({ ...job, position: c.store.position(job) });

/** The route a path matches, with its job id and file name as placeholders. */
function routeOf(method = 'GET', path: string) {
  const parts = path.split('/').filter(Boolean);
  const [version, kind, id, part, name] = parts;
  const shape = [version, kind, id && ':id', part, name && ':name', ...parts.slice(5)];
  return { route: `${method} /${shape.filter(Boolean).join('/')}`, id, name };
}

async function handle(c: Context, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!authorized(req.headers.authorization, c.options.token))
    return send(
      res,
      401,
      { error: 'This needs the agent’s bearer token.' },
      { 'www-authenticate': 'Bearer', connection: 'close' },
    );
  const url = new URL(req.url ?? '/', 'http://agent');
  const { route, id = '', name = '' } = routeOf(req.method, url.pathname);
  if (route === 'GET /v1/health') {
    const health = await (c.options.health ?? machineHealth)(c.options.dir);
    const queue = { running: c.queue.running, queued: c.store.queued().length };
    return send(res, health.ok ? 200 : 503, { ...health, queue });
  }
  if (route === 'POST /v1/jobs') {
    const params = decodeParams(req.headers[HEADER] as string | undefined);
    if (Number(req.headers['content-length']) > LIMITS.archive)
      throw new Refused(`The archive passes ${LIMITS.archive} bytes.`, 413);
    const job = await c.store.create(params, req);
    c.queue.kick();
    return send(res, 201, view(c, job));
  }
  const job = c.store.jobs.get(id);
  if (!job) return send(res, 404, { error: 'No such route or job.' });
  return handleJob(c, job, { route, name, url, res });
}

/** The routes of one job. */
async function handleJob(
  c: Context,
  job: Job,
  { route, name, url, res }: { route: string; name: string; url: URL; res: ServerResponse },
): Promise<void> {
  if (route === 'GET /v1/jobs/:id') return send(res, 200, view(c, job));
  if (route === 'POST /v1/jobs/:id/cancel') {
    if (await c.queue.cancel(job)) return send(res, 200, view(c, job));
    return send(res, 409, { error: `The job has already ended: ${job.state}.` });
  }
  if (route === 'GET /v1/jobs/:id/log') return sendLog(c, job, url, res);
  // Only a file the job made, named as the client encoded it: nothing else on disk is reachable.
  const made = job.files.find((file) => encodeURIComponent(file) === name);
  if (route === 'GET /v1/jobs/:id/files/:name' && made) {
    const file = join(c.store.folder(job.id), 'files', made);
    const headers = {
      'content-type': 'application/octet-stream',
      'content-length': (await stat(file)).size,
    };
    res.writeHead(200, headers);
    return pipeline(createReadStream(file), res);
  }
  return send(res, 404, { error: 'No such route or file.' });
}

/** The log from `?offset=`, with the job's state as it was before the read: once that is final, the log is whole. */
async function sendLog(c: Context, job: Job, url: URL, res: ServerResponse): Promise<void> {
  const offset = Number(url.searchParams.get('offset') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0)
    throw new Refused('offset must be a whole number of bytes.');
  const state = job.state;
  const position = c.store.position(job);
  const bytes = await readLog(join(c.store.folder(job.id), 'log.txt'), offset);
  res.writeHead(200, {
    'content-type': 'text/plain; charset=utf-8',
    'x-job-state': state,
    'x-job-position': position === null ? '' : String(position),
  });
  res.end(bytes);
}

/** The agent: its jobs loaded, old ones swept (now and hourly), the queue started. */
export async function createAgent(options: AgentOptions): Promise<Agent> {
  const store = new Store(options.dir);
  await store.load();
  await store.sweep();
  const queue = new Queue(store, options.spawn ?? spawnStep, options.limitMinutes);
  const server = createServer({ maxHeaderSize: 64 * 1024 });
  const c: Context = { server, store, queue, options };
  server.on('request', (req: IncomingMessage, res: ServerResponse) =>
    handle(c, req, res).catch((error: Error) => {
      if (res.headersSent) return void res.destroy();
      const status = error instanceof Refused ? error.status : 500;
      send(res, status, { error: error.message }, { connection: 'close' });
    }),
  );
  const sweeper = setInterval(() => void store.sweep().catch(() => {}), 60 * 60_000).unref();
  server.on('close', () => clearInterval(sweeper));
  queue.kick();
  return { server, store, queue };
}
