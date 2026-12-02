import { randomUUID } from 'node:crypto';
import type { DiagnosticSentence, ReusedSnapshotScene } from '@buffcore/contracts/workbench';
import { t as prototypeT } from '../prototype/messages.ts';
import { UnsavedSnapshot } from '../prototype/record-look.ts';
import type { GitRead } from '../prototype/report.ts';
import { type ReviewProof, StaleInputs } from '../prototype/review-snapshot.ts';
import { SNAPSHOT_TIMEOUT_MS } from '../prototype/snapshot-storage.ts';
import { UnfinishedSnapshot } from '../prototype/snapshot-trust.ts';
import { commandT as t } from './commands.ts';
import { withoutBlocking } from './git-replay.ts';
import { readSnapshotCheckout, snapshotCheckout } from './prototype-checkout.ts';
import {
  captureReviewProof,
  LinkedCheckout,
  linkedCheckout,
  linkedSteps,
  localSnapshotResult,
  type PrototypeSource,
  prototypeSource,
  savedSnapshotResult,
  verifyRecordProof,
} from './prototype-review.ts';
import { forgetLinkedSnapshot, rememberLinkedSnapshot } from './save-linked-snapshot.ts';
import { runPrototypeSnapshot, type UiServerOptions } from './server.ts';
import type { DiagnosticRun } from './snapshot-diagnostics.ts';
import { snapshotFailure } from './snapshot-problems.ts';
import type { SnapshotProgress } from './snapshot-progress.ts';
import { diagnosticsText, diagnosticsView } from './snapshot-view.ts';

export { SNAPSHOT_TIMEOUT_MS };
export const SNAPSHOT_OUTPUT_BYTES = 2 * 1024 * 1024;
type Status = 'idle' | 'serversNeeded' | 'running' | 'stopped' | 'failed' | 'passed';
type Session = {
  status: Status;
  run?: PrototypeSource;
  proof?: ReviewProof;
  diagnostics?: DiagnosticRun['diagnostics'];
  progress?: SnapshotProgress;
  result?: { scenes: number; reused?: ReusedSnapshotScene[]; withoutApi?: string[] };
};
type Options = Pick<UiServerOptions, 'runner' | 'stack' | 'snapshotLimits' | 'onFullSnapshot'>;
/** Main keeps the runner id `snapshot`; a change in its own checkout runs on `snapshot:<change>`. */
export const runnerId = (change: string, linked: boolean) =>
  linked ? (`snapshot:${change}` as const) : 'snapshot';
export const sameSource = (
  a: Pick<PrototypeSource, 'change' | 'checkout' | 'commit'> | undefined,
  b: PrototypeSource,
) => a?.change === b.change && a.checkout === b.checkout && a.commit === b.commit && !b.dirty;

/** Session state contains only captured diagnostics and counted progress. */
export class SnapshotSessions {
  private sessions = new Map<string, Session>();
  /** One running snapshot per change; a change in its own checkout never waits for main's. */
  private active = new Map<string, { controller: AbortController; linked: boolean }>();
  private options: Options;
  private shutdown?: AbortSignal;
  private saved?: { head: string; change: string; result: Session['result'] };
  constructor(options: Options, shutdown?: AbortSignal) {
    this.options = options;
    this.shutdown = shutdown;
    shutdown?.addEventListener(
      'abort',
      () => {
        for (const { controller } of this.active.values())
          controller.abort(t('ui.snapshot.shutdown'));
      },
      { once: true },
    );
  }
  answer(change: string) {
    const checked = snapshotCheckout(this.options.runner.cwd, change);
    const due = this.due(checked);
    const { source } = checked;
    return this.view(
      checked,
      due,
      due[3] ? savedSnapshotResult(source.checkout, source.commit, change) : undefined,
      due[4] ? this.refusal(source, due[0]) : undefined,
    );
  }
  /** The poll's answer: its Git lookups never block the server (git-replay.ts). */
  async read(change: string) {
    const checked = await readSnapshotCheckout(this.options.runner.cwd, change);
    const { source } = checked;
    const due = this.due(checked);
    const [saved, refusal] = await Promise.all([
      due[3]
        ? withoutBlocking((read) =>
            savedSnapshotResult(source.checkout, source.commit, change, read),
          )
        : undefined,
      due[4] ? withoutBlocking((read) => this.refusal(source, due[0], read)) : undefined,
    ]);
    return this.view(checked, due, saved, refusal);
  }
  /**
   * The session, whether it is idle on a quiet checkout, the saved result already known, and
   * whether this answer must look up the saved result and the record proof.
   */
  private due({ source, place }: ReturnType<typeof snapshotCheckout>) {
    const session = this.sessions.get(source.change) ?? { status: 'idle' as const };
    const quiet = !source.dirty && !place;
    const idle = !session.result && session.status === 'idle' && quiet;
    const kept =
      this.saved?.head === source.commit && this.saved.change === source.change
        ? this.saved
        : undefined;
    const proof = session.status === 'passed' && !!session.proof && quiet;
    return [session, idle, kept?.result, idle && !kept, proof] as const;
  }
  /**
   * Why the proof does not hold (the studio's words), or nothing when it does. The cheap checks
   * only (the source rule, the report's `dirty` flag and a finished report), as each poll runs
   * them; deriving the design and sample data again from the commit is Record's own step.
   */
  private refusal(source: PrototypeSource, session: Session, read?: GitRead): string | undefined {
    try {
      verifyRecordProof(source, session.proof as ReviewProof, read);
    } catch (error) {
      return error instanceof UnsavedSnapshot ||
        error instanceof UnfinishedSnapshot ||
        error instanceof StaleInputs
        ? error.message
        : prototypeT('prototype.staleSnapshot');
    }
  }
  private view(
    { source, place }: ReturnType<typeof snapshotCheckout>,
    due: ReturnType<SnapshotSessions['due']>,
    saved: Session['result'],
    refusal: string | undefined,
  ) {
    const [session, idle, kept, lookedUp, proofDue] = due;
    if (lookedUp) this.saved = { head: source.commit, change: source.change, result: saved };
    const result = session.result ?? (idle ? (lookedUp ? saved : kept) : undefined);
    const recordable = proofDue && refusal === undefined;
    const output =
      refusal ?? (session.diagnostics ? diagnosticsView(session.diagnostics).output : undefined);
    const linked = {
      linked: !!place,
      ...(place?.here ? { here: true } : {}),
      ...(place?.coding ? { coding: true } : {}),
    };
    return {
      status: 200,
      body: {
        ...session,
        ...(session.diagnostics ? diagnosticsView(session.diagnostics) : {}),
        source,
        ...(result ? { result } : {}),
        recordable,
        output,
        ...linked,
      },
      head: source,
    };
  }
  record(change: string) {
    const place = linkedCheckout(this.options.runner.cwd, change);
    if (place) throw new LinkedCheckout(linkedSteps(place, change));
    const session = this.sessions.get(change);
    if (session?.status !== 'passed' || !session.proof) throw new Error(t('ui.snapshot.proof'));
    return verifyRecordProof(prototypeSource(this.options.runner.cwd, change), session.proof);
  }
  stop(change: string) {
    this.active.get(change)?.controller.abort(t('ui.snapshot.stopped'));
  }
  /** A change in its own checkout is busy with its own run only; the others share main's runner. */
  busy(change: string, linked: boolean) {
    const runs = this.options.runner.all();
    if (linked) return this.active.has(change) || runs[runnerId(change, true)]?.state === 'running';
    return (
      [...this.active.values()].some((run) => !run.linked) || runs.snapshot?.state === 'running'
    );
  }
  serversNeeded(change: string) {
    this.sessions.set(change, { status: 'serversNeeded' });
  }
  closed() {
    return this.shutdown?.aborted;
  }
  private fail(
    source: PrototypeSource,
    linked: boolean,
    sentence?: DiagnosticSentence,
    status: 'failed' | 'stopped' = 'failed',
    run?: DiagnosticRun,
  ) {
    const diagnostics = run?.diagnostics ?? snapshotFailure(source.checkout, [], { sentence });
    this.sessions.set(source.change, { diagnostics, status, run: source });
    const id = runnerId(source.change, linked);
    if (this.options.runner.all()[id]?.state !== 'running')
      this.options.runner.record(id, { state: 'failed', diagnostics });
    console.error(
      t('ui.snapshot.failure', { change: source.change, reason: diagnosticsText(diagnostics) }),
    );
  }
  private complete(
    source: PrototypeSource,
    linked: boolean,
    run: DiagnosticRun | undefined,
    selected = false,
  ) {
    if (run?.state !== 'passed') {
      this.fail(source, linked, undefined, 'failed', run);
      return;
    }
    if (!sameSource(source, prototypeSource(this.options.runner.cwd, source.change))) {
      this.fail(source, linked, 'ui.snapshot.sourceChanged');
      return;
    }
    // A selected run can keep working-tree evidence. Only a full studio run issues proof.
    const proof = selected ? undefined : captureReviewProof(source, run.files?.[0]);
    // Read first: a run whose result cannot be read leaves nothing for Save to commit.
    const result = localSnapshotResult(source.checkout, run.files?.[0]);
    // What Save may commit for a change in its own checkout is exactly what this run took.
    if (linked && proof)
      rememberLinkedSnapshot(this.options.runner.cwd, source, run.files?.[0], proof);
    this.sessions.set(source.change, {
      status: 'passed',
      ...(proof ? { proof } : {}),
      result,
    });
    // Only a full run that passed starts the critique, as a fresh turn of its own.
    if (proof) this.options.onFullSnapshot?.(source, run.files?.[0]);
  }

  start(source: PrototypeSource, linked: boolean, scenes?: string[]) {
    const controller = new AbortController();
    this.active.set(source.change, { controller, linked });
    if (linked) forgetLinkedSnapshot(this.options.runner.cwd, source.change);
    this.sessions.set(source.change, { status: 'running', run: source, progress: { done: 0 } });
    controller.signal.addEventListener(
      'abort',
      () => {
        const reason = String(controller.signal.reason);
        this.fail(
          source,
          linked,
          reason === t('ui.snapshot.stopped') ? 'ui.snapshot.stopped' : 'ui.snapshot.shutdown',
          reason === t('ui.snapshot.stopped') ? 'stopped' : 'failed',
        );
      },
      { once: true },
    );
    void runPrototypeSnapshot(
      this.options.runner.cwd,
      controller.signal,
      runnerId(source.change, linked),
      {
        cwd: source.checkout,
        ...(scenes === undefined ? {} : { scenes }),
        listedOnly: true,
        snapshotRunId: randomUUID(),
        onSnapshotProgress: (progress) => {
          const session = this.sessions.get(source.change);
          if (session?.status === 'running') session.progress = progress;
        },
        limits: this.options.snapshotLimits ?? {
          timeoutMs: SNAPSHOT_TIMEOUT_MS,
          maxOutputBytes: SNAPSHOT_OUTPUT_BYTES,
        },
      },
    )
      .then((run) => {
        if (!controller.signal.aborted) this.complete(source, linked, run, scenes !== undefined);
      })
      .catch(() => {
        if (!controller.signal.aborted) this.fail(source, linked, 'ui.snapshot.failed.empty');
      })
      .finally(() => {
        if (this.active.get(source.change)?.controller === controller)
          this.active.delete(source.change);
      });
  }
}
