// `ape prototype snapshot [--scene <key>] [--remake] [--json]`, against the development servers
// that are running (`ape dev`).

import { join, relative } from 'node:path';
import type { Scene } from '@buffcore/config';
import { findRoot } from '../../project.ts';
import { designState } from '../design/state.ts';
import {
  type CapturedSnapshotCommand,
  captureSnapshotCommand,
  printCommandFailure,
  type RawSnapshotResult,
} from '../ui/snapshot-diagnostics-command.ts';
import { configuredSnapshotRedact } from '../ui/snapshot-redaction.ts';
import { accessDenied } from './access-denied.ts';
import { readModel } from './data.ts';
import { MAX_SHOT_HEIGHT } from './full-shot.ts';
import { number, t } from './messages.ts';
import {
  newestReport,
  renderRetries,
  requireCommitted,
  shortCommit,
  unsavedWork,
} from './report.ts';
import type { FallbackCounter } from './scene-look.ts';
import type { SceneSelection } from './scene-selection.ts';
import { cliSelector } from './selector-run.ts';
import { remakeScreenshots, takeSnapshot } from './snapshot.ts';
import { SnapshotAccessRefused } from './snapshot-refused.ts';
import type { SnapshotServers } from './snapshot-servers.ts';
import {
  requireServers,
  type Servers,
  type Setup,
  type SetupFlags,
  setup,
} from './snapshot-setup.ts';
import { shareShots } from './snapshot-shared-shots.ts';
import { exitOnSignals } from './snapshot-signals.ts';

export { loadScenes } from './snapshot-setup.ts';

/** `ownFirst` (the studio's run asks for it) draws the scenes this branch changed first. */
export interface SnapshotFlags extends Pick<SetupFlags, 'ownFirst'> {
  /** Scene patterns to snapshot, including scenes that failed in an earlier run. */
  scene?: SceneSelection;
  /** Per-scene rendering deadline, in seconds. */
  sceneTimeout?: number;
  /** Make the last committed snapshot's screenshots again, from the commit checked out. */
  remake?: boolean;
  /** Scene pages open at once, 1 to 4 (`--pages`); unset, the cores and the free memory say. */
  pages?: number;
  /** `--full`: every theme, mode and pseudo-locale, not only the floor (S3b). */
  full?: boolean;
  json?: boolean;
}

/** Snapshot (or remake) as the flags say; the screenshots, report and data model on disk. */
async function snapshotted(
  flags: SnapshotFlags,
  hints: Set<string>,
  onFallback: FallbackCounter,
): Promise<RawSnapshotResult> {
  const servers: Servers = {};
  // A signal takes the run's servers down and frees its locks, then ends the process.
  const unhook = exitOnSignals(() => {
    servers.own?.kill();
    servers.locks?.release();
  });
  try {
    return await drawn(flags, hints, servers, onFallback);
  } finally {
    unhook();
    await servers.own?.stop();
    servers.locks?.release();
  }
}

/** `--remake`: the last committed snapshot's screenshots, drawn again. */
async function remade(run: Setup, onFallback: FallbackCounter): Promise<RawSnapshotResult> {
  const { root, dir, scene, options } = run;
  requireCommitted(root, 'the screenshots are made again from the commit checked out');
  const report = await newestReport(root);
  if (!report) throw new Error('No snapshot here to make again: run ape prototype snapshot.');
  console.log(`Making the screenshots of snapshot ${report.commit} again:`);
  const made = await remakeScreenshots({ ...options, commit: report.commit, report, onFallback });
  const folder = relative(root, join(dir, report.commit)).replaceAll('\\', '/');
  const base = { folder, commit: report.commit, scene: scene ?? null, remade: true };
  return {
    ok: made.problems.length === 0,
    ...base,
    seconds: run.seconds(),
    screenshots: made.screenshots.length,
    ...(made.retried?.length ? { retried: made.retried } : {}),
    ...(made.renderRetried?.length ? { renderRetried: made.renderRetried } : {}),
    cut: made.cut,
    problems: made.problems,
    ...(made.loadFailures?.length ? { loadFailures: made.loadFailures } : {}),
    ...(made.scriptErrors?.length ? { scriptErrors: made.scriptErrors } : {}),
  };
}

/** The snapshot itself: every scene (or the ones asked for), then its report. */
async function taken(run: Setup, commit: string, onFallback: FallbackCounter) {
  const { root, own, servers, scene, checkout, urls } = run;
  const unsaved = unsavedWork(root);
  const design = await designState(root);
  const runId = process.env.APE_SNAPSHOT_RUN_ID;
  const model = await readModel(root).catch((error: unknown) => {
    if (accessDenied(error)) throw new SnapshotAccessRefused('prototype.snapshotDataAccess');
    throw error;
  });
  return takeSnapshot({
    ...run.options,
    commit,
    onFallback,
    checkCheckout: servers.own
      ? () => {
          checkout?.check();
          servers.own?.check();
        }
      : checkout?.check,
    progress: run.progress,
    prepare:
      scene === undefined
        ? (remaining) =>
            (servers.own ?? { prepare: (r: readonly Scene[]) => requireServers(urls, r) }).prepare(
              remaining,
            )
        : undefined,
    // Asked once more just before report.json is written: the ports must still be the run's own.
    beforeReport: own ? () => (servers.own as SnapshotServers).verify() : undefined,
    api: servers.own ? ('stand-in' as const) : undefined,
    environment: own?.base,
    serverExit: servers.own?.exit,
    design: design?.hash,
    // Asked again after the scenes are drawn: an edit made while they were drawn counts too.
    dirty: () => unsaved || unsavedWork(root),
    runId: runId && /^[a-f0-9-]{36}$/.test(runId) ? runId : undefined,
    // Fresh, read-only agent turns pick looks beyond the floor (S3c); never the turn running this.
    selector: cliSelector(root),
    artifacts: { 'data.json': model, ...(design ? { 'design.json': design } : {}) },
  });
}

async function drawn(
  flags: SnapshotFlags,
  hints: Set<string>,
  servers: Servers,
  onFallback: FallbackCounter,
): Promise<RawSnapshotResult> {
  const run = await setup(flags, servers);
  if (flags.remake) return remade(run, onFallback);
  const { root, own, scene, picked, dir } = run;
  const commit = shortCommit(root, run.checkout?.head);
  const count = scene
    ? `scene ${Array.isArray(scene) ? scene.join(', ') : scene}`
    : `${run.scenes.scenes.length} scenes`;
  console.log(`Snapshot of ${count}:`);
  const report = await taken(run, commit, onFallback);
  if (own && !run.comp && report.scene === undefined && !report.problems.length)
    await shareShots(root, join(dir, commit), report);
  const selected = new Set(picked.map((scene) => scene.key));
  const fresh = report.scenes.filter((scene) => selected.has(scene.key));
  const cut = fresh.filter((scene) => scene.cut).map((scene) => scene.key);
  const retried = fresh
    .filter((scene) => scene.retried && !scene.reusedFrom)
    .map((scene) => scene.key);
  const renderRetried = renderRetries(fresh.filter((scene) => !scene.reusedFrom));
  if (!flags.json && report.hints?.length) {
    const redact = configuredSnapshotRedact(root);
    for (const hint of report.hints) if (selected.has(hint.scene)) hints.add(redact(hint.detail));
  }
  return {
    ok: report.problems.length === 0,
    folder: relative(root, join(dir, commit)).replaceAll('\\', '/'),
    commit,
    scene: report.scene ?? null,
    ...(report.partialReason ? { partialReason: report.partialReason } : {}),
    ...(retried.length ? { retried } : {}),
    ...(renderRetried.length ? { renderRetried } : {}),
    remade: false,
    seconds: run.seconds(),
    screenshots: fresh.reduce((n, s) => n + Object.keys(s.screenshots).length, 0),
    cut,
    problems: report.problems,
    loadFailures: report.scenes.flatMap(({ key, loadFailure }) =>
      loadFailure ? [{ scene: key, ...loadFailure }] : [],
    ),
    scriptErrors: report.scenes.flatMap(({ key, scriptError }) =>
      scriptError ? [{ scene: key, ...scriptError }] : [],
    ),
    keptProblems:
      scene === undefined
        ? undefined
        : new Set(
            report.problems.flatMap((p, i) => (p.scene && !selected.has(p.scene) ? [i] : [])),
          ),
  };
}

/** The note for shots cut at the cap, to follow the run's own lines; empty when none was. */
const cutNote = (cut: readonly string[] | undefined) =>
  cut?.length
    ? `Cut at ${MAX_SHOT_HEIGHT} px, the tallest a shot gets (a note, not a problem): ${cut.join(', ')}.`
    : '';

function print(result: Extract<CapturedSnapshotCommand, { kind: 'passed' }>['result']): void {
  const where = `${result.folder}, in ${result.seconds} s`;
  const cut = result.cut?.length ? `\n${cutNote(result.cut)}` : '';
  if (result.remade) {
    console.log(`\n${result.screenshots} screenshots made again in ${where}.${cut}`);
    return;
  }
  console.log(
    `\n${result.screenshots} screenshots, report.json, data.json and design.json in ${where}${cut}`,
  );
  console.log(
    `Checked in the languages drawn, pseudo-locales included: text not translated (en-XA), text cut off, touch targets under 44 px (app scenes), text too faint to read (every mode)${result.scene ? '' : ", each theme's contrast in every mode"}.`,
  );
  console.log(t(result.scene ? 'prototype.selectedPassed' : 'prototype.fullPassed'));
}

function printNotes(
  result?: Pick<RawSnapshotResult, 'retried' | 'renderRetried' | 'partialReason'>,
) {
  const errors = result?.renderRetried ?? [];
  const timedOut = result?.retried?.filter((key) => !errors.some(({ scene }) => scene === key));
  if (timedOut?.length) console.log(t('prototype.timeoutRetried', { scenes: timedOut.join(', ') }));
  for (const { scene, error } of errors)
    console.log(t('prototype.renderRetried', { scene, error }));
  if (result?.partialReason) console.log(result.partialReason);
}

/** `ape prototype snapshot`: needs `ape dev` running. Fails (exit 1) when a check fails. */
export async function snapshot(flags: SnapshotFlags = {}): Promise<void> {
  const hints = new Set<string>();
  const fallbacks = { look: 0, scene: 0 };
  const countFallback: FallbackCounter = (kind) => {
    fallbacks[kind]++;
  };
  const captured = await captureSnapshotCommand(
    () => snapshotted(flags, hints, countFallback),
    findRoot,
  );
  if (!flags.json && fallbacks.look + fallbacks.scene > 0)
    console.log(
      t('prototype.drawFallbacks', {
        looks: number(fallbacks.look),
        scenes: number(fallbacks.scene),
      }),
    );
  if (captured.kind !== 'passed') {
    printCommandFailure(captured, flags.json, console.log);
    const note = captured.kind === 'failed' && !flags.json ? cutNote(captured.metadata?.cut) : '';
    if (note) console.log(note);
    if (!flags.json) printNotes(captured.metadata);
    for (const hint of hints) console.log(hint);
    return;
  }
  if (flags.json) process.stdout.write(`${JSON.stringify(captured.result, null, 2)}\n`);
  else {
    print(captured.result);
    printNotes(captured.result);
    for (const hint of hints) console.log(hint);
  }
  process.exitCode = 0;
}
