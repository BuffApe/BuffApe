import type { PrototypeProblem } from '@buffcore/contracts/prototype';
import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { safeLoadFailure } from '../prototype/load-failure.ts';
import { t as prototypeT } from '../prototype/messages.ts';
import { MilestoneVersionsPending } from '../prototype/milestone-key.ts';
import type { RenderRetry } from '../prototype/report.ts';
import type { LoadFailure } from '../prototype/scene-errors.ts';
import { SceneSelectionError } from '../prototype/scene-selection.ts';
import { SnapshotCheckoutChanged } from '../prototype/snapshot-checkout.ts';
import { SnapshotServerUnavailable } from '../prototype/snapshot-recovery.ts';
import { SnapshotAccessRefused, SnapshotRefused } from '../prototype/snapshot-refused.ts';
import { commandT as t } from './commands.ts';
import { compareFailed, compareReason } from './compare-failure-result.ts';
import { failedSnapshotResult, snapshotFailure } from './snapshot-problems.ts';
import { type SnapshotProgress, snapshotProgress } from './snapshot-progress.ts';
import { configuredSnapshotRedact, type SnapshotRedact } from './snapshot-redaction.ts';
import { diagnosticsText, diagnosticsView } from './snapshot-view.ts';

/** Private execution result: consumed immediately by captureSnapshotCommand, never printed. */
export interface RawSnapshotResult {
  /** Every render and check passed (`--remake` only renders). */
  ok: boolean;
  /** The snapshot's folder from the product's root: `prototype/snapshots/<commit>`. */
  folder: string;
  commit: string;
  scene: string | string[] | null;
  partialReason?: string;
  retried?: string[];
  renderRetried?: RenderRetry[];
  loadFailures?: (LoadFailure & { scene: string })[];
  scriptErrors?: (LoadFailure & { scene: string })[];
  remade: boolean;
  seconds: number;
  /** The screenshots made. */
  screenshots: number;
  /** The scenes with a shot cut at the height cap: a note, not a problem. Absent when none. */
  cut?: string[];
  problems: PrototypeProblem[];
  /** Indexes of carried-over problems in the report. */
  keptProblems?: ReadonlySet<number> | undefined;
}

type Metadata = Omit<RawSnapshotResult, 'ok' | 'problems' | 'keptProblems'>;
export type CapturedSnapshotCommand =
  | { kind: 'passed'; result: Metadata & { ok: true; problems: [] } }
  | {
      kind: 'failed' | 'refused';
      diagnostics: SafeDiagnostics;
      metadata?: Metadata;
    };

function metadata(
  result: RawSnapshotResult,
  redact?: SnapshotRedact,
  redactRetry = redact,
  root = '',
): Metadata {
  const text = (value: string, safeText = redact): string => {
    if (!safeText) return value;
    try {
      // Each field is a transport string, even when its contents look like JSON keys or numbers.
      const safe: unknown = JSON.parse(safeText(JSON.stringify([value])));
      return Array.isArray(safe) && typeof safe[0] === 'string' ? safe[0] : '[redacted]';
    } catch {
      return '[redacted]';
    }
  };
  const made: Metadata = {
    folder: text(result.folder),
    commit: text(result.commit),
    scene:
      result.scene === null
        ? null
        : Array.isArray(result.scene)
          ? result.scene.map((scene) => text(scene))
          : text(result.scene),
    remade: result.remade,
    seconds: result.seconds,
    screenshots: result.screenshots,
  };
  if (result.cut?.length) made.cut = result.cut.map((scene) => text(scene));
  if (result.retried?.length)
    made.retried = result.retried.map((scene) => text(scene, redactRetry));
  if (result.renderRetried?.length)
    made.renderRetried = result.renderRetried.map(({ scene, error }) => ({
      scene: text(scene, redactRetry),
      error: text(error, redactRetry),
    }));
  if (result.partialReason) made.partialReason = text(result.partialReason);
  for (const field of ['loadFailures', 'scriptErrors'] as const) {
    const failures = result[field];
    if (failures?.length)
      made[field] = failures.map(({ scene, ...failure }) => ({
        scene: text(scene),
        ...safeLoadFailure(root, scene, failure),
      }));
  }
  return made;
}

function publishProgress(write: typeof console.error, progress: SnapshotProgress): void {
  const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
  const number = new Intl.NumberFormat(locale, { useGrouping: false });
  write(
    t(progress.total === undefined ? 'ui.snapshot.progress.done' : 'ui.snapshot.progress.total', {
      done: number.format(progress.done),
      total: number.format(progress.total ?? 0),
    }),
  );
}

type DiagnosticFailure = Extract<CapturedSnapshotCommand, { kind: 'failed' | 'refused' }>;

/** Snapshot execution returns metadata only after failed text has also passed redaction. */
export function captureSnapshotCommand(
  work: () => Promise<RawSnapshotResult>,
  rootOf: () => string,
): Promise<CapturedSnapshotCommand> {
  return captureDiagnosticCommand(async (root) => {
    const result = await work();
    if (result.ok) {
      const redactRetry = result.retried?.length ? configuredSnapshotRedact(root) : undefined;
      return {
        kind: 'passed' as const,
        result: {
          ...metadata(result, undefined, redactRetry, root),
          ok: true as const,
          problems: [] as [],
        },
      };
    }
    const redact = configuredSnapshotRedact(root);
    return {
      kind: 'failed' as const,
      metadata: metadata(result, redact, redact, root),
      diagnostics: snapshotFailure(root, result.problems, {
        redact,
        keptProblems: result.keptProblems,
      }),
    };
  }, rootOf);
}

export function captureCompareCommand<T>(work: () => T | Promise<T>, rootOf: () => string) {
  return captureDiagnosticCommand(
    async () => ({ kind: 'passed' as const, result: await work() }),
    rootOf,
    true,
  );
}

/** Both CLI doors execute and catch inside capture; only counted progress and safe results leave. */
async function captureDiagnosticCommand<T>(
  work: (root: string) => Promise<T>,
  rootOf: () => string,
  compare = false,
): Promise<T | DiagnosticFailure> {
  const previous = {
    log: console.log,
    error: console.error,
    warn: console.warn,
    info: console.info,
    debug: console.debug,
    trace: console.trace,
    dir: console.dir,
  };
  const progress = snapshotProgress((value) => publishProgress(previous.error, value));
  const collect = (...values: unknown[]) => progress(`${values.map(String).join(' ')}\n`);
  Object.assign(console, Object.fromEntries(Object.keys(previous).map((key) => [key, collect])));
  let root = '';
  try {
    root = rootOf();
    return await work(root);
  } catch (error) {
    if (error instanceof SnapshotCheckoutChanged)
      return {
        kind: 'refused',
        diagnostics: snapshotFailure(root, [], {
          sentence: 'prototype.checkoutChanged',
          subjects: [error.before, error.after],
        }),
      };
    if (error instanceof MilestoneVersionsPending)
      return {
        kind: 'failed',
        diagnostics: snapshotFailure(root, [], { sentence: 'prototype.milestonePending' }),
      };
    if (compare) return compareFailed(root, error);
    const raw = error instanceof Error ? error.message : String(error);
    return {
      kind: 'refused',
      diagnostics:
        error instanceof SnapshotAccessRefused
          ? snapshotFailure(root, [], { sentence: error.sentence })
          : error instanceof SceneSelectionError || error instanceof SnapshotRefused
            ? snapshotFailure(
                root,
                error.details.map((detail) => ({ path: 'prototype/scenes.ts', line: 1, detail })),
              )
            : error instanceof SnapshotServerUnavailable
              ? snapshotFailure(root, error.problems)
              : failedSnapshotResult(root, JSON.stringify({ error: raw })),
    };
  } finally {
    Object.assign(console, previous);
  }
}

/** Failure printing accepts only the captured value, in both text and JSON modes. */
export function printCommandFailure(
  captured: DiagnosticFailure,
  json = false,
  write: (text: string) => void = console.error,
): void {
  const view = diagnosticsView(captured.diagnostics);
  if (json)
    process.stdout.write(
      `${JSON.stringify(
        Object.assign(
          {
            ok: false,
            ...captured.metadata,
            diagnostics: captured.diagnostics,
            ...view,
            ...(captured.kind === 'refused' || !captured.metadata ? { error: view.output } : {}),
          },
          compareReason(captured.diagnostics.sentence),
        ),
        null,
        2,
      )}\n`,
    );
  else {
    write(diagnosticsText(captured.diagnostics));
    for (const failure of [
      ...(captured.metadata?.loadFailures ?? []),
      ...(captured.metadata?.scriptErrors ?? []),
    ]) {
      write(prototypeT('prototype.loadFailure', { ...failure }));
      if (failure.imports.length)
        write(prototypeT('prototype.importChain', { imports: failure.imports.join(' → ') }));
    }
  }
  process.exitCode = captured.kind === 'refused' ? 2 : 1;
}
