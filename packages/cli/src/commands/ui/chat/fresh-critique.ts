// The critique as its own turn (0.8.43): after a passing full snapshot (taken from the Prototype
// page, or by the Prototype step's agent during its turn) a fresh, read-only turn reads it and the
// studio writes design/critique.md from its answer. One at a time, one queued, and never twice for
// the same report in the same checkout.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AgentsFile, CRITIQUE_FILE } from '@buffcore/contracts/workbench';
import { factsChanged } from '../merge-events.ts';
import type { Start, stopTree } from '../runner.ts';
import { freshReady } from './fresh-codex.ts';
import { type FreshRun, runFresh, stopFresh } from './fresh-launch.ts';
import { critiquePrompt, critiqueText, secretNote } from './fresh-prompts.ts';
import { passingFullReport } from './fresh-report.ts';
import type { FreshStore } from './fresh-store.ts';
import { hostLaunched } from './host-launched.ts';
import { plainPath } from './store.ts';

export interface CritiqueSource {
  change?: string;
  checkout: string;
}
interface Pending {
  source: CritiqueSource;
  report?: string;
}

const REPORT = /^prototype\/snapshots\/[a-f0-9]{7,64}$/;
const keyOf = ({ source, report }: Pending) => (report ? `${source.checkout}|${report}` : '');

export class CritiqueTurns {
  private run?: FreshRun & { key: string };
  private queued?: Pending;
  private closed = false;
  private readonly root: string;
  private readonly start: Start;
  private readonly stop: typeof stopTree;
  private readonly store: FreshStore;
  private readonly settings: () => AgentsFile | undefined;

  constructor(
    root: string,
    start: Start,
    stop: typeof stopTree,
    store: FreshStore,
    settings: () => AgentsFile | undefined,
  ) {
    this.root = root;
    this.start = start;
    this.stop = stop;
    this.store = store;
    this.settings = settings;
  }

  /** A Prototype turn ended: a passing full snapshot it took itself (since it began) starts one. */
  async afterTurn(startedAt: number): Promise<void> {
    const report = await passingFullReport(this.root, startedAt).catch(() => undefined);
    if (report) this.after({ checkout: this.root }, report);
  }

  /** A full snapshot passed: start its critique, or queue it behind the one running. */
  after(source: CritiqueSource, report?: string): boolean {
    const pending = { source, ...(report && REPORT.test(report) ? { report } : {}) };
    const key = keyOf(pending);
    if (this.closed || (key && (this.store.critiqued(key) || this.run?.key === key))) return false;
    // An agent with no fresh read-only turn (OpenCode) leaves the critique to a person.
    if (!freshReady(this.agent(), source.checkout)) return false;
    if (this.run) {
      this.queued = pending;
      return false;
    }
    this.begin(pending, key);
    return true;
  }

  private agent() {
    const settings = this.settings();
    return settings?.work.validation ?? settings?.default ?? 'claude';
  }

  private begin(pending: Pending, key: string): void {
    const settings = this.settings();
    const agent = this.agent();
    if (!freshReady(agent, pending.source.checkout)) return;
    const choice = {
      ...(settings?.model?.validation ? { model: settings.model.validation } : {}),
      ...(settings?.effort?.validation ? { effort: settings.effort.validation } : {}),
    };
    const { source, report } = pending;
    const record = {
      agent,
      at: new Date().toISOString(),
      ...(source.change ? { change: source.change } : {}),
      ...(report ? { report } : {}),
    };
    keep(() => this.store.saveCritique({ ...record, state: 'running' }));
    const folder = source.checkout;
    const prompt = critiquePrompt(report);
    const host = hostLaunched(this.root);
    const run = runFresh(this.start, { agent, folder, prompt, checks: true, host, ...choice });
    this.run = { ...run, key };
    void run.result.then(({ text, seconds, secret }) => {
      this.run = undefined;
      if (this.closed) return;
      // The file only, never the value: the answer itself is gone.
      if (secret) console.warn(secretNote(secret));
      const body = text === undefined ? undefined : critiqueText(text);
      const written = !!body && keep(() => writeCritique(folder, body));
      if (written && key) keep(() => this.store.markCritiqued(key));
      keep(() =>
        this.store.saveCritique({
          ...record,
          seconds,
          state: written ? 'done' : 'failed',
          ...(written ? { file: CRITIQUE_FILE } : {}),
        }),
      );
      if (written) factsChanged('unsaved');
      const next = this.queued;
      this.queued = undefined;
      if (next) this.after(next.source, next.report);
    });
  }

  running(): boolean {
    return !!this.run;
  }

  close(): void {
    this.closed = true;
    this.queued = undefined;
    if (this.run) stopFresh(this.run, this.stop);
  }
}

/** A record that cannot be written never fails the turn that started it. */
export function keep(write: () => void): boolean {
  try {
    write();
    return true;
  } catch {
    return false;
  }
}

/** The studio writes the critique; the agent's turn wrote nothing. Never through a link. */
function writeCritique(folder: string, body: string): void {
  const design = plainPath(join(folder, 'design'));
  mkdirSync(design, { recursive: true });
  writeFileSync(plainPath(join(design, 'critique.md')), body);
}
