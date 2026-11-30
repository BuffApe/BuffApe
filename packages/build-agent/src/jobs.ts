// The jobs on disk, one folder each under `<data>/jobs/<id>/`: `job.json` (the record, which is
// the queue across restarts), `log.txt` and `files/` (what it made), and until the job ends
// `secrets.json`, `source.tar` and `work/` (the workspace). The rest goes 7 days after it ended.
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type JobParams, LIMITS, Refused } from './params.ts';

export type State = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled';
export const FINISHED: readonly State[] = ['succeeded', 'failed', 'canceled'];
export const KEEP_DAYS = 7;

export interface Job extends Omit<JobParams, 'secrets'> {
  id: string;
  state: State;
  /** The secrets' names; their values stay in `secrets.json` until the job ends. */
  secrets: string[];
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  /** A failed step's exit code (`null` when it was stopped or never ran a step). */
  exitCode?: number | null;
  /** Why it failed or stopped, in a sentence. */
  summary?: string;
  errorLines?: string[];
  /** What it made, in `files/`: the build and its `build.json`. */
  files: string[];
}

/** An id that sorts by creation: the queue's order. */
const newId = () => `${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;

/** Counts the archive's bytes as they arrive and stops past the limit. */
const limited = (max: number) => {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      done(seen > max ? new Refused(`The archive passes ${max} bytes.`, 413) : null, chunk);
    },
  });
};

export class Store {
  readonly jobs = new Map<string, Job>();
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
  }

  folder(id: string): string {
    return join(this.dir, 'jobs', id);
  }

  /** The jobs on disk. One that was running when the agent stopped didn't finish: it failed. */
  async load(): Promise<void> {
    await mkdir(join(this.dir, 'jobs'), { recursive: true, mode: 0o700 });
    for (const id of await readdir(join(this.dir, 'jobs'))) {
      const text = await readFile(join(this.folder(id), 'job.json'), 'utf8').catch(() => '');
      if (!text) {
        // No record: the agent stopped while the archive came in.
        await rm(this.folder(id), { recursive: true, force: true });
        continue;
      }
      const job = JSON.parse(text) as Job;
      this.jobs.set(job.id, job);
      if (job.state === 'running')
        await this.finish(job, {
          state: 'failed',
          exitCode: null,
          summary: 'The agent restarted during the build.',
        });
    }
  }

  /** A new queued job: its archive saved, its record and secrets written. */
  async create(params: JobParams, source: Readable): Promise<Job> {
    const { secrets, ...rest } = params;
    const job: Job = {
      id: newId(),
      state: 'queued',
      ...rest,
      secrets: Object.keys(secrets),
      createdAt: new Date().toISOString(),
      files: [],
    };
    const folder = this.folder(job.id);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    try {
      const archive = createWriteStream(join(folder, 'source.tar'), { mode: 0o600 });
      await pipeline(source, limited(LIMITS.archive), archive);
      await writeFile(join(folder, 'secrets.json'), JSON.stringify(secrets), { mode: 0o600 });
    } catch (error) {
      await rm(folder, { recursive: true, force: true });
      throw error;
    }
    await this.save(job);
    this.jobs.set(job.id, job);
    return job;
  }

  async save(job: Job): Promise<void> {
    const file = join(this.folder(job.id), 'job.json');
    await writeFile(`${file}.new`, JSON.stringify(job, null, 2), { mode: 0o600 });
    await rename(`${file}.new`, file);
  }

  async update(job: Job, patch: Partial<Job>): Promise<void> {
    Object.assign(job, patch);
    await this.save(job);
  }

  /**
   * The job ends: its outcome recorded, and its secrets, archive and workspace (with Xcode's and
   * EAS's build data) gone from the disk at once. Its record, log and files stay.
   */
  async finish(job: Job, outcome: Partial<Job>): Promise<void> {
    // Removed first: once a job shows as ended, its workspace is gone.
    for (const name of ['secrets.json', 'source.tar', 'work'])
      await rm(join(this.folder(job.id), name), { recursive: true, force: true, maxRetries: 3 });
    await this.update(job, { ...outcome, finishedAt: new Date().toISOString() });
  }

  async secrets(id: string): Promise<Record<string, string>> {
    const text = await readFile(join(this.folder(id), 'secrets.json'), 'utf8').catch(() => '{}');
    return JSON.parse(text);
  }

  /** The jobs waiting, first in line first. */
  queued(): Job[] {
    return [...this.jobs.values()]
      .filter((j) => j.state === 'queued')
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  /** 0 while it runs, its place in line while it waits, `null` once it ended. */
  position(job: Job): number | null {
    if (job.state === 'running') return 0;
    if (job.state !== 'queued') return null;
    return this.queued().indexOf(job) + 1;
  }

  /** Removes the jobs that ended more than 7 days ago: record, log and files. */
  async sweep(now = Date.now()): Promise<string[]> {
    const before = now - KEEP_DAYS * 24 * 60 * 60_000;
    const old = [...this.jobs.values()].filter(
      (job) => job.finishedAt && Date.parse(job.finishedAt) < before,
    );
    for (const job of old) {
      await rm(this.folder(job.id), { recursive: true, force: true });
      this.jobs.delete(job.id);
    }
    return old.map((job) => job.id);
  }
}
