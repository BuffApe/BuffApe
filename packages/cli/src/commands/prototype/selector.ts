// The selector (S3c): two fresh, read-only turns of the product's configured agent and model, the
// ones the critique uses (plan/agents.md's validation work), through the studio's fresh-turn launch
// (fresh-launch.ts). Each is a new process and a new session: never a resume, never the agent that
// built the change, whose turn may be the one running this snapshot. Never blocks: no agent, CI, a
// host launcher, a failure, a timeout or an answer out of shape leaves the floor alone, with why.
import type { AgentsFile } from '@buffcore/contracts/workbench';
import { type FreshAgent, freshAgent, freshUnready } from '../ui/chat/fresh-codex.ts';
import { type FreshLaunch, runFresh, stopFresh } from '../ui/chat/fresh-launch.ts';
import { hostLaunchedEnv } from '../ui/chat/host-launched.ts';
import { type Start, stopTree } from '../ui/runner.ts';
import {
  parseAnswer,
  type SelectorAnswer,
  type SelectorBounds,
  type SelectorDrop,
  type SelectorPick,
  unionPicks,
} from './selector-answer.ts';
import { type SelectorInput, selectorPrompt } from './selector-prompt.ts';

/** How long one selector turn may take. */
export const SELECTOR_SECONDS = 120;
/** How long a stopped turn may take to close before its settings file is removed anyway. */
const STOP_WAIT_MS = 5000;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref?.());

/** Why the floor was drawn alone, or why a turn gave nothing. */
export type SelectorWhy =
  | 'full'
  | 'scene'
  | 'agent-unsupported'
  | 'codex-sandbox'
  | 'ci'
  | 'host'
  | 'launch'
  | 'failed'
  | 'timeout'
  | 'shape'
  | 'secret';

export interface SelectorTurn {
  agent: FreshAgent;
  model?: string;
  effort?: string;
  /** `done`, or why the turn gave nothing. */
  state: 'done' | Extract<SelectorWhy, 'launch' | 'failed' | 'timeout' | 'shape' | 'secret'>;
  seconds: number;
  /** With 'secret': the secret file whose value the answer quoted (never the value). */
  file?: string;
}

/** What `report.json` keeps of the run's selector, in `selector`. */
export interface SelectorRecord {
  /** Absent when at least one turn answered; else why the floor was drawn alone. */
  skipped?: SelectorWhy;
  /** With 'agent-unsupported': the agent plan/agents.md sets, which has no fresh read-only turn. */
  agent?: string;
  /** With 'secret': the secret file whose value a turn's answer quoted (never the value). */
  file?: string;
  turns: SelectorTurn[];
  picks: SelectorPick[];
  dropped: SelectorDrop[];
  /** The floor's looks, to tell a later full run which looks this run drew. */
  floor: string[];
}

export interface SelectorDeps {
  start: Start;
  settings: AgentsFile | undefined;
  env: NodeJS.ProcessEnv;
  stop?: typeof stopTree;
  seconds?: number;
  /** The bounded wait after a timeout (tests shorten it). */
  stopWaitMs?: number;
  /** The person's home, whose Claude settings give the turn their denies and sign-in. */
  home?: string;
}

/** The floor alone, and why. */
export const skippedRun = (
  why: SelectorWhy,
  floor: readonly string[],
  turns: SelectorTurn[] = [],
) => ({
  skipped: why,
  turns,
  picks: [],
  dropped: [],
  floor: [...floor],
});

/** Run both turns and keep their union; never throws. */
export async function runSelector(
  folder: string,
  input: SelectorInput,
  deps: SelectorDeps,
): Promise<SelectorRecord> {
  const { settings, env } = deps;
  // As the critique: without plan/agents.md, Claude Code.
  const agent = settings?.work.validation ?? settings?.default ?? 'claude';
  // Only an agent with a fresh read-only turn (fresh-launch.ts) takes it, as for the critique.
  const unready = freshUnready(agent, folder);
  if (unready || !freshAgent(agent)) {
    const why = unready !== 'codex-sandbox' ? 'agent-unsupported' : unready;
    return { ...skippedRun(why, input.floor), agent };
  }
  // A test run counts as CI: a child the tests start must never reach a live agent.
  if (env.CI || env.VITEST) return skippedRun('ci', input.floor);
  // The host's own launcher starts every turn; a terminal run can't.
  if (hostLaunchedEnv(env)) return skippedRun('host', input.floor);
  const choice = {
    ...(settings?.model?.validation ? { model: settings.model.validation } : {}),
    ...(settings?.effort?.validation ? { effort: settings.effort.validation } : {}),
  };
  const bounds: SelectorBounds = {
    scenes: new Set(input.scenes.map((scene) => scene.key)),
    looks: new Set(input.looks),
    floor: new Set(input.floor),
  };
  const launch = { agent, folder, ...choice, ...(deps.home ? { home: deps.home } : {}) };
  const one = await selectorTurn(deps, { ...launch, prompt: selectorPrompt(input) });
  if (!one.answer) {
    const skipped = skippedRun(one.turn.state as SelectorWhy, input.floor, [one.turn]);
    return one.turn.file ? { ...skipped, file: one.turn.file } : skipped;
  }
  const first = unionPicks([one.answer], bounds).picks.map(({ scene, look }) => ({
    scene,
    ...(look ? { look } : {}),
  }));
  const two = await selectorTurn(deps, { ...launch, prompt: selectorPrompt(input, first) });
  return {
    turns: [one.turn, two.turn],
    ...unionPicks([one.answer, two.answer], bounds),
    floor: [...input.floor],
  };
}

async function selectorTurn(
  deps: SelectorDeps,
  launch: FreshLaunch,
): Promise<{ turn: SelectorTurn; answer?: SelectorAnswer }> {
  const started = Date.now();
  const record = (state: SelectorTurn['state']): SelectorTurn => ({
    agent: launch.agent ?? 'claude',
    ...(launch.model ? { model: launch.model } : {}),
    ...(launch.effort ? { effort: launch.effort } : {}),
    state,
    seconds: Math.max(0, Math.floor((Date.now() - started) / 1000)),
  });
  const run = runFresh(deps.start, launch);
  if (!run.child) return { turn: record('launch') };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'timeout'>((done) => {
    timer = setTimeout(() => done('timeout'), (deps.seconds ?? SELECTOR_SECONDS) * 1000);
    timer.unref?.();
  });
  const result = await Promise.race([run.result, late]);
  clearTimeout(timer);
  if (result === 'timeout') {
    stopFresh(run, deps.stop ?? stopTree);
    // The stopped tree closes the child, which removes the turn's settings file; if it never does,
    // the file goes after a bounded wait.
    await Promise.race([run.result, wait(deps.stopWaitMs ?? STOP_WAIT_MS)]);
    run.release?.();
    return { turn: record('timeout') };
  }
  if (result.secret) return { turn: { ...record('secret'), file: result.secret } };
  if (result.text === undefined) return { turn: record('failed') };
  const answer = parseAnswer(result.text);
  return answer ? { turn: record('done'), answer } : { turn: record('shape') };
}
