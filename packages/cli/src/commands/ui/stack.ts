// The studio owns only its child; surviving servers are stopped by this checkout's `ape stop`.
import { type ChildProcess, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { previewWatch } from '../../usage-events.ts';
import { type Probe, probeUrl } from './app-probe.ts';
import { studioDevStart } from './prototype-origin.ts';
import { type Start, startChild, stopTree, Tail } from './runner.ts';
import { en } from './stack.en.ts';
import { es } from './stack.es.ts';

export interface StackAddresses {
  app: string;
  admin: string;
  api: string;
}

type StackInfo = StudioState['stack'];
type Answers = NonNullable<StackInfo['answers']>;
type Docker = NonNullable<StackInfo['docker']>;
export type DockerExec = (
  file: string,
  args: string[],
  options: { cwd: string; encoding: 'utf8'; shell: false; timeout: number; windowsHide: true },
) => Promise<{ stdout: string }>;
const dockerExec: DockerExec = (file, args, options) => promisify(execFile)(file, args, options);
const messages = createI18n({ catalogs: [{ en, es }] });

export { type Probe, probeUrl } from './app-probe.ts';

/** Compose v2 emits either an array or one JSON object per line. */
function composeState(stdout: string): Docker {
  const text = stdout.trim();
  const rows: unknown[] = !text
    ? []
    : text.startsWith('[')
      ? JSON.parse(text)
      : text.split(/\r?\n/).map((line) => JSON.parse(line));
  if (!Array.isArray(rows)) return 'unknown';
  const states = rows.map((row) => {
    if (!row || typeof row !== 'object' || !('State' in row)) return 'unknown';
    const { State, Health } = row as { State: unknown; Health?: unknown };
    if (typeof State !== 'string') return 'unknown';
    return State === 'running' && (!Health || Health === 'healthy') ? 'up' : 'down';
  });
  if (states.includes('unknown')) return 'unknown';
  return states.length > 0 && states.every((state) => state === 'up') ? 'up' : 'down';
}

/** One missed probe is not a stopped app for Take: the last good answer counts this long (ms). */
export const PROBE_KEEP_MS = 20_000;

export class Stack {
  private appGoodAt = -Infinity;
  private child: ChildProcess | null = null;
  private tail = new Tail();
  private answers: Answers | undefined;
  private stopping = false;
  private beginning = false;
  private generation = 0;
  private clash = false;
  private docker: Docker | undefined;
  private dockerAt = -Infinity;
  private dockerPending = false;
  private readonly cwd: string;
  private readonly urls: StackAddresses;
  private readonly start: Start;
  private studioOrigin: string | undefined;
  private appFrame: StackInfo['appFrame'];
  private readonly probe: Probe;
  private readonly exec: DockerExec;
  private readonly now: () => number;
  /** Tells `preview_started` once for this start (usage). */
  private previewed: ((ok: boolean) => void) | undefined;

  constructor(
    cwd: string,
    urls: StackAddresses,
    start: Start = startChild,
    probe: Probe = probeUrl,
    exec: DockerExec = dockerExec,
    now: () => number = Date.now,
  ) {
    this.cwd = cwd;
    this.urls = urls;
    this.start = start;
    this.probe = probe;
    this.exec = exec;
    this.now = now;
  }

  /** The local studio server supplies this only after binding its actual listener. */
  prototypeOrigin(origin: string | undefined): void {
    this.studioOrigin = origin;
  }

  /**
   * What the probes say now. The answers shown never lag; only Take's availability uses the kept
   * moment the app last answered. A probe that began before a release, a start or a stop is dropped.
   */
  private async checkPorts(fresh = false): Promise<void> {
    const generation = this.generation;
    const [api, admin, app] = await Promise.all([
      this.probe(this.urls.api),
      this.probe(this.urls.admin),
      this.checkApp(),
    ]);
    if (generation !== this.generation) return;
    this.answers = { api: !!api, admin: !!admin, app: app.answers };
    this.appFrame = app.frame;
    if (app.answers) this.appGoodAt = this.now();
    if (app.answers) this.previewed?.(true);
    else if (fresh) this.appGoodAt = -Infinity;
  }

  /** Probe all three now and trust the answer: a click never relies on the kept one. */
  async refresh(): Promise<void> {
    await this.checkPorts(true);
  }

  private async checkApp() {
    const result = await this.probe(this.urls.app, this.studioOrigin);
    // LAN and tunnel addresses still get the usual reachability check.
    const answers =
      result === 'unprobed'
        ? (await this.probe(this.urls.app)) === true
        : result === true || result === 'blocked';
    return { answers, frame: typeof result === 'string' ? result : undefined };
  }

  private async checkDocker(): Promise<void> {
    if (this.dockerPending || this.now() - this.dockerAt < 10_000) return;
    this.dockerPending = true;
    this.dockerAt = this.now();
    try {
      if (!existsSync(join(this.cwd, 'infra/docker/compose.yml'))) {
        this.docker = 'unknown';
        return;
      }
      const { stdout } = await this.exec(
        'docker',
        ['compose', '-f', 'infra/docker/compose.yml', 'ps', '--all', '--format', 'json'],
        { cwd: this.cwd, encoding: 'utf8', shell: false, timeout: 2000, windowsHide: true },
      );
      this.docker = composeState(stdout);
    } catch {
      this.docker = 'unknown';
    } finally {
      this.dockerAt = this.now();
      this.dockerPending = false;
    }
  }

  /** HTTP availability and the product's own containers are independent facts. */
  async check(fresh = false): Promise<void> {
    await Promise.all([this.checkPorts(fresh), this.checkDocker()]);
  }

  private held(): string[] {
    return Object.keys(this.urls).filter((key) => this.answers?.[key as keyof Answers]);
  }

  private clashSentence(): string {
    const held = this.held();
    const keys = held.length ? held : Object.keys(this.urls);
    const ports = [...new Set(keys.map((key) => new URL(this.urls[key as keyof Answers]).port))];
    const error = this.tail.toString().split('EADDRINUSE')[1] ?? '';
    const named = this.clash ? ports.filter((port) => new RegExp(`\\b${port}\\b`).test(error)) : [];
    const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '')
      ? 'es'
      : 'en';
    return messages.t(locale, 'ui.stack.held', {
      ports: (named.length ? named : ports).join(', '),
    });
  }

  info(): StackInfo {
    const live = this.child !== null && this.child.exitCode === null;
    const earlierStart = this.clash || (!live && this.held().length > 0);
    const up = this.answers && Object.values(this.answers).every(Boolean);
    const state = this.stopping
      ? 'stopping'
      : earlierStart || up
        ? 'running'
        : live || this.beginning
          ? 'starting'
          : 'stopped';
    const output = this.clash ? this.clashSentence() : this.tail.toString();
    // Take is offered while the app answered within the keep; a frame that failed in that time is not told "not running" (its own failure shows).
    const appRecent =
      !this.stopping && (this.answers?.app === true || this.now() - this.appGoodAt < PROBE_KEEP_MS);
    return {
      state,
      ...this.urls,
      ...(this.answers ? { answers: this.answers, earlierStart, appRecent } : {}),
      ...(this.appFrame ? { appFrame: this.appFrame } : {}),
      ...(this.docker ? { docker: this.docker } : {}),
      ...(output ? { output } : {}),
    };
  }

  /** Re-probe before starting, including when the last poll said stopped. */
  begin(): void {
    if (this.beginning || this.stopping || (this.child && this.child.exitCode === null)) return;
    this.beginning = true;
    // A poll already in flight must not write over what this fresh start reads.
    this.generation++;
    void this.prepare(this.generation).finally(() => {
      this.beginning = false;
    });
  }

  private async prepare(generation: number): Promise<void> {
    await this.checkPorts(true);
    if (this.stopping || generation !== this.generation) return;
    this.tail = new Tail();
    if (this.held().length) {
      this.tail.add(this.clashSentence());
      return;
    }
    this.clash = false;
    const child = studioDevStart(() => this.studioOrigin, this.start)(
      { program: 'ape', args: ['dev'], json: false },
      this.cwd,
    );
    const output = (d: Buffer) => {
      this.tail.add(d);
      if (this.tail.toString().includes('EADDRINUSE')) this.clash = true;
    };
    child.stdout?.on('data', output);
    child.stderr?.on('data', output);
    const previewed = previewWatch(this.now(), this.now);
    child.once('close', () => {
      previewed(false);
      if (this.child === child) this.child = null;
    });
    this.child = child;
    this.previewed = previewed;
  }

  /** Closing this studio releases only its own child. */
  release(): void {
    this.generation++;
    if (this.child) stopTree(this.child);
    this.child = null;
  }

  /** Ownership checks live in `ape stop`; never kill an answering process ourselves. */
  end(): void {
    if (this.stopping) return;
    this.generation++;
    this.stopping = true;
    const stop = this.start({ program: 'ape', args: ['stop'], json: false }, this.cwd);
    stop.stdout?.on('data', (d: Buffer) => this.tail.add(d));
    stop.stderr?.on('data', (d: Buffer) => this.tail.add(d));
    stop.once('close', async () => {
      if (this.child) stopTree(this.child);
      this.child = null;
      this.clash = false;
      // Nothing that began before this stop ended may say the app is still there.
      this.generation++;
      this.appGoodAt = -Infinity;
      await this.check(true);
      this.stopping = false;
    });
  }
}
