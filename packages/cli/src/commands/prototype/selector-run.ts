// The selector in a snapshot run (S3c): after the floor is known and before drawing, the selector's
// picks are added to the run (scenes drawn again, looks beyond the floor); the report keeps them. A
// full run (`--full` or a shared change) skips it, and records the selector's misses for later turns.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentName } from '../agent-names.ts';
import { parseAgentsFile } from '../agents-file.ts';
import { hostGitBytes } from '../safe-git.ts';
import { freshEnvironment } from '../ui/chat/fresh-codex.ts';
import { agentStart } from '../ui/chat/process.ts';
import { t } from './messages.ts';
import type { SnapshotReport } from './report.ts';
import type { Run } from './scene.ts';
import { runSelector, SELECTOR_SECONDS, type SelectorRecord, skippedRun } from './selector.ts';
import { extrasOf } from './selector-answer.ts';
import { findMisses, readMisses, recordMisses } from './selector-misses.ts';
import type { SelectorInput } from './selector-prompt.ts';
import type { SnapshotOptions } from './snapshot.ts';
import { findAncestor } from './snapshot-ancestor.ts';
import { allLooks, drawnLooks, lookName } from './snapshot-matrix.ts';

/** How a snapshot run asks the selector: the CLI's real turns, or a test's fake. */
export type Selector = (folder: string, input: SelectorInput) => Promise<SelectorRecord>;

/** The diff a turn reads at most, in characters. */
const DIFF_CHARS = 40_000;

/** The CLI's selector: plan/agents.md's validation agent and model, through the studio's launch. */
export function cliSelector(root: string, env: NodeJS.ProcessEnv = process.env): Selector {
  return async (folder, input) => {
    let settings: ReturnType<typeof parseAgentsFile> | undefined;
    try {
      settings = parseAgentsFile(readFileSync(join(root, 'plan', 'agents.md'), 'utf8'));
    } catch {
      settings = undefined;
    }
    // The environment of the agent turn that runs this snapshot never reaches the selector's.
    const source = freshEnvironment(env);
    let start: ReturnType<typeof agentStart>;
    try {
      start = agentStart(root, source);
    } catch {
      return skippedRun('launch', input.floor);
    }
    const home = process.platform === 'win32' ? env.USERPROFILE : env.HOME;
    return runSelector(folder, input, { start, settings, env, ...(home ? { home } : {}) });
  };
}

function diffSince(root: string, base: string | undefined): string {
  if (!base) return '';
  const read = (args: string[]) => {
    try {
      return hostGitBytes(root, [
        'diff',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        ...args,
        base,
      ]).toString();
    } catch {
      return '';
    }
  };
  const stat = read(['--stat']);
  const patch = stat.length < DIFF_CHARS ? read([]) : '';
  const text = `${stat}\n${patch}`;
  return text.length > DIFF_CHARS ? `${text.slice(0, DIFF_CHARS)}\n[diff cut]` : text;
}

/** Ask the selector (whole floor runs only) and add its picks to the run; never throws. */
export async function selectForRun(options: SnapshotOptions, run: Run): Promise<void> {
  if (!options.selector) return;
  const floor = drawnLooks({ ...run, matrix: 'floor' }).map(lookName);
  const why = run.matrix !== 'floor' ? 'full' : options.scene !== undefined ? 'scene' : undefined;
  let record: SelectorRecord;
  if (why) record = skippedRun(why, floor);
  else {
    const base = options.root ? findAncestor(options.root, run.commit)?.report.commit : undefined;
    const input: SelectorInput = {
      ...(base ? { base } : {}),
      diff: options.root ? diffSince(options.root, base) : '',
      scenes: options.scenes.scenes.map(({ key, surface, view }) => ({ key, surface, view })),
      floor,
      looks: allLooks(run).map(lookName),
      misses: readMisses(options.dir),
    };
    record = await options
      .selector(options.root ?? process.cwd(), input)
      .catch(() => skippedRun('failed', floor));
  }
  run.selector = record;
  const extras = extrasOf(record.picks);
  run.redraw = extras.scenes;
  run.extraLooks = extras.looks;
  if (record.skipped && record.skipped !== 'full' && record.skipped !== 'scene')
    console.log(
      t('prototype.selectorSkipped', {
        why: t(`prototype.selector.${record.skipped}`, {
          seconds: SELECTOR_SECONDS,
          agent: agentName(record.agent ?? ''),
          file: record.file,
        }),
      }),
    );
  else if (record.picks.length)
    console.log(t('prototype.selectorAdded', { count: record.picks.length }));
}

/** After a whole full run: note the problems in looks the last selector run didn't draw. */
export function afterFullRun(options: SnapshotOptions, report: SnapshotReport): void {
  if (!options.selector || !options.root || report.matrix !== 'full') return;
  try {
    const last = findAncestor(options.root, report.commit)?.report;
    recordMisses(options.dir, findMisses(report, last));
  } catch {
    /* Learning never fails a run. */
  }
}
