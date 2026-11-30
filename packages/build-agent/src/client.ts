// The client: submit a job with its archive, follow its log, download what it made. Anything that
// keeps it from running (no answer, a refused token or parameter) is an `AgentError`.
import { spawnSync } from 'node:child_process';
import { createWriteStream, openAsBlob, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { FINISHED, type Job, type State } from './jobs.ts';
import { CHUNK } from './log.ts';
import { encodeParams, HEADER, type JobInput } from './params.ts';

/** Where the agent is, and its token. */
export interface AgentAddress {
  url: string;
  token: string;
}

/** A job as the agent answers it. */
export type JobView = Job & { position: number | null };

/** The job couldn't run: the agent didn't answer, or refused the token or a parameter. */
export class AgentError extends Error {}

async function call(agent: AgentAddress, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = { authorization: `Bearer ${agent.token}`, ...init.headers };
  let res: Response;
  try {
    res = await fetch(new URL(path, agent.url), { ...init, headers });
  } catch (error) {
    const why = (error as Error & { cause?: Error }).cause?.message ?? (error as Error).message;
    throw new AgentError(`The build agent at ${agent.url} didn't answer: ${why}`);
  }
  if (res.ok) return res;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new AgentError(`The build agent refused (${res.status}): ${body.error ?? res.statusText}`);
}

/** Sends the archive (a tar, gzipped or not) and the job's parameters: the job, queued. */
export async function submit(agent: AgentAddress, archive: string, params: JobInput) {
  const body = await openAsBlob(archive);
  const headers = { 'content-type': 'application/x-tar', [HEADER]: encodeParams(params) };
  const res = await call(agent, '/v1/jobs', { method: 'POST', headers, body });
  return (await res.json()) as JobView;
}

export async function jobOf(agent: AgentAddress, id: string): Promise<JobView> {
  return (await (await call(agent, `/v1/jobs/${id}`)).json()) as JobView;
}

/** Writes the job's log as it grows, and its place in line while it waits; answers it once ended. */
export async function follow(
  agent: AgentAddress,
  id: string,
  write: (text: string) => void,
  everyMs = 2000,
): Promise<JobView> {
  const decoder = new TextDecoder();
  let offset = 0;
  let place = '';
  let wait = Math.min(100, everyMs);
  for (;;) {
    const res = await call(agent, `/v1/jobs/${id}/log?offset=${offset}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const state = res.headers.get('x-job-state') as State;
    const position = res.headers.get('x-job-position') ?? '';
    if (state === 'queued' && position !== place) write(`Waiting: number ${position} in line.\n`);
    place = position;
    offset += bytes.length;
    if (bytes.length) write(decoder.decode(bytes, { stream: true }));
    // Once ended the log is whole: read it to the end. Until then, ask again soon, then every 2 s.
    if (FINISHED.includes(state)) {
      if (!bytes.length) return jobOf(agent, id);
    } else if (bytes.length < CHUNK) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, everyMs);
    }
  }
}

/** Downloads each file the job made into `out`: their paths. */
export async function download(agent: AgentAddress, job: Job, out: string): Promise<string[]> {
  await mkdir(out, { recursive: true });
  const paths: string[] = [];
  for (const name of job.files) {
    const res = await call(agent, `/v1/jobs/${job.id}/files/${encodeURIComponent(name)}`);
    const path = join(out, basename(name));
    await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(path));
    paths.push(path);
  }
  return paths;
}

export interface BuildOptions {
  /** Where the files go. */
  out: string;
  /** The log and progress, as they come. */
  write: (text: string) => void;
  everyMs?: number;
}

/** Submit, follow, download: the job as it ended, and the files when it made them. */
export async function buildOnAgent(
  agent: AgentAddress,
  archive: string,
  params: JobInput,
  options: BuildOptions,
): Promise<{ job: JobView; files: string[] }> {
  const queued = await submit(agent, archive, params);
  options.write(`Job ${queued.id} sent to ${agent.url}.\n`);
  const job = await follow(agent, queued.id, options.write, options.everyMs);
  if (job.state !== 'succeeded') return { job, files: [] };
  return { job, files: await download(agent, job, options.out) };
}

/** A failed job in words: its sentence and its last error lines. */
export const sayFailure = (job: Job) =>
  [
    `The build ${job.state === 'canceled' ? 'was canceled' : 'failed'}: ${job.summary ?? job.state}`,
    ...(job.errorLines ?? []).map((line) => `  ${line}`),
  ].join('\n');

/**
 * The archive to send: an archive file as it is, or a folder's committed files (`git archive` of
 * HEAD, written into `scratch`) with the commit.
 */
export function archiveOf(source: string, scratch: string): { file: string; commit?: string } {
  if (statSync(source).isFile()) return { file: source };
  const git = (args: string[]) => spawnSync('git', args, { cwd: source, encoding: 'utf8' });
  const file = join(scratch, 'source.tar');
  if (git(['archive', '--format=tar', '-o', file, 'HEAD']).status !== 0)
    throw new AgentError(
      `git archive failed in ${source}: it must be a git repository with a commit.`,
    );
  return { file, commit: git(['rev-parse', 'HEAD']).stdout.trim() };
}
