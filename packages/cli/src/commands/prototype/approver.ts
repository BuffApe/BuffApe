// The approver turn (S4): at Autopilot, one fresh, read-only turn of the agent and model the product
// set for validation (plan/agents.md, the critique's own choice) reads the version's report, the
// critique and the diff, and answers approve or decline with a reason. Through the studio's fresh-turn
// launch (fresh-launch.ts): a new process and a new session, never a resume, so never the agent that
// built the change and never the selector's turns. Never throws: a failure, a timeout or an answer out
// of shape is no approval, with why.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentsFile } from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { parseAgentsFile } from '../agents-file.ts';
import { freshAgent, freshEnvironment, freshUnready } from '../ui/chat/fresh-codex.ts';
import { type FreshLaunch, LOOP_CHECKS, runFresh, stopFresh } from '../ui/chat/fresh-launch.ts';
import { critiquePrompt, critiqueText } from '../ui/chat/fresh-prompts.ts';
import { hostLaunched } from '../ui/chat/host-launched.ts';
import { agentStart } from '../ui/chat/process.ts';
import { type Start, stopTree } from '../ui/runner.ts';
import { fenceData } from './fence.ts';

/** What the loop's critique turn is told beyond the studio's own critique prompt. */
const LOOP_CRITIQUE = `In this turn run the checks only as \`${LOOP_CHECKS[0]}\` and \`${LOOP_CHECKS[1]}\`, not through pnpm, and do not read design/critique.md: judge the snapshot afresh.`;

/** How long the approver turn may take. */
export const APPROVER_SECONDS = 180;
/** How long the critique turn may take: it runs the design and i18n checks. */
export const CRITIC_SECONDS = 600;

/** The fixed answer, read at this edge. */
export const ApproverAnswer = z
  .object({
    decision: z.enum(['approve', 'decline']),
    reason: z.string().trim().min(1).max(300),
  })
  .strict();
export type ApproverAnswer = z.infer<typeof ApproverAnswer>;

export interface ApproverInput {
  change: string;
  version: number;
  /** The report's folder, `prototype/snapshots/<commit>`. */
  report: string;
  /** The diff the version brings, bounded. */
  diff: string;
  /** The critique the studio's own fresh turn wrote for this report, in this loop. */
  critique: string;
}

/** Why no answer: no agent that can take the turn, a test or CI run, or the turn's own failure. */
export type ApproverWhy =
  | 'agent'
  | 'ci'
  | 'launch'
  | 'failed'
  | 'timeout'
  | 'shape'
  | 'secret'
  | 'codex-sandbox';
export type ApproverResult =
  | (ApproverAnswer & { state: 'done'; agent: string; model?: string; session?: string })
  | { state: ApproverWhy; agent?: string; file?: string };

export type Approver = (input: ApproverInput) => Promise<ApproverResult>;

/** The critique turn's answer (the report text), or why there is none. */
export type CriticResult =
  | { state: 'done'; text: string }
  | { state: ApproverWhy; agent?: string; file?: string };
/** Run the studio's fresh critique turn for one report folder. */
export type Critic = (report: string) => Promise<CriticResult>;

export interface ApproverDeps {
  root: string;
  start: Start;
  settings: AgentsFile | undefined;
  env: NodeJS.ProcessEnv;
  stop?: typeof stopTree;
  seconds?: number;
  home?: string;
}

/** The critique's choice: the validation agent, else the default, else Claude Code. */
export const approverAgent = (settings: AgentsFile | undefined) =>
  settings?.work.validation ?? settings?.default ?? 'claude';

export function approverPrompt(input: ApproverInput): string {
  return [
    'You are the approver of one prototype version. Read only; write and run nothing.',
    `Change ${input.change}, version ${input.version}. Read ${input.report}/report.json.`,
    'Approve only when the screens the change touches look finished, every check passed and the critique names no must-fix problem.',
    'Answer with one JSON object and nothing else: {"decision":"approve"|"decline","reason":"<one line>"}.',
    fenceData('critique', input.critique),
    fenceData('diff', input.diff),
  ].join('\n');
}

export function parseApproverAnswer(text: string | undefined): ApproverAnswer | undefined {
  if (!text) return;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return;
  try {
    const parsed = ApproverAnswer.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return;
  }
}

type Turn =
  | { state: 'done'; text: string; agent: string; model?: string; session?: string }
  | { state: ApproverWhy; agent: string; file?: string };

/** One fresh read-only turn of the validation agent (the critique's choice); never throws. */
async function freshTurn(
  deps: ApproverDeps,
  prompt: string,
  checks: boolean,
  seconds: number,
  loop = false,
): Promise<Turn> {
  const agent = approverAgent(deps.settings);
  // Only an agent with a fresh read-only turn (fresh-launch.ts) takes it, as for the critique.
  // Codex too, unless the product's own Codex settings could widen its read-only turn.
  const unready = freshUnready(agent, deps.root);
  if (unready || !freshAgent(agent)) return { state: unready ?? 'agent', agent };
  // A test run counts as CI: a child the tests start must never reach a live agent.
  if (deps.env.CI || deps.env.VITEST) return { state: 'ci', agent };
  const model = deps.settings?.model?.validation;
  const effort = deps.settings?.effort?.validation;
  // A new process and session even when the builder is the same agent kind: never its own approver.
  const launch: FreshLaunch = {
    agent,
    folder: deps.root,
    prompt,
    checks,
    ...(loop ? { loop } : {}),
    host: hostLaunched(deps.root),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(deps.home ? { home: deps.home } : {}),
  };
  const run = runFresh(deps.start, launch);
  if (!run.child) return { state: 'launch', agent };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'timeout'>((done) => {
    timer = setTimeout(() => done('timeout'), (deps.seconds ?? seconds) * 1000);
    timer.unref?.();
  });
  const result = await Promise.race([run.result, late]);
  clearTimeout(timer);
  if (result === 'timeout') {
    stopFresh(run, deps.stop ?? stopTree);
    return { state: 'timeout', agent };
  }
  // The answer quoted a secret value: dropped, and only the file is named (fresh-secrets.ts).
  if (result.secret) return { state: 'secret', agent, file: result.secret };
  if (result.text === undefined) return { state: 'failed', agent };
  return {
    state: 'done',
    text: result.text,
    agent,
    ...(model ? { model } : {}),
    ...(result.session ? { session: result.session } : {}),
  };
}

/** Run the approver turn once; never throws. */
export async function runApprover(
  input: ApproverInput,
  deps: ApproverDeps,
): Promise<ApproverResult> {
  const turn = await freshTurn(deps, approverPrompt(input), false, APPROVER_SECONDS);
  if (turn.state !== 'done') return turn;
  const answer = parseApproverAnswer(turn.text);
  if (!answer) return { state: 'shape', agent: turn.agent };
  const { text: _, ...who } = turn;
  return { ...who, ...answer };
}

/** Run the studio's critique as its own fresh turn, as after a full snapshot; never throws. */
export async function runCritic(report: string, deps: ApproverDeps): Promise<CriticResult> {
  const prompt = `${critiquePrompt(report)}${LOOP_CRITIQUE}
`;
  const turn = await freshTurn(deps, prompt, true, CRITIC_SECONDS, true);
  if (turn.state !== 'done') return turn;
  const text = critiqueText(turn.text);
  return text ? { state: 'done', text } : { state: 'shape', agent: turn.agent };
}

/** The validation agent's settings and a launch for this product; undefined start: no launch. */
function cliDeps(root: string, env: NodeJS.ProcessEnv) {
  let settings: AgentsFile | undefined;
  try {
    settings = parseAgentsFile(readFileSync(join(root, 'plan', 'agents.md'), 'utf8'));
  } catch {
    settings = undefined;
  }
  let start: Start | undefined;
  try {
    // The building turn's session never reaches the fresh turn's process.
    start = agentStart(root, freshEnvironment(env));
  } catch {
    start = undefined;
  }
  const home = process.platform === 'win32' ? env.USERPROFILE : env.HOME;
  return { root, start, settings, env, ...(home ? { home } : {}) };
}

/** The CLI's approver: plan/agents.md's validation agent and model, through the studio's launch. */
export function cliApprover(root: string, env: NodeJS.ProcessEnv = process.env): Approver {
  return async (input) => {
    const { start, ...deps } = cliDeps(root, env);
    if (!start) return { state: 'launch', agent: approverAgent(deps.settings) };
    return runApprover(input, { ...deps, start });
  };
}

/** The CLI's critique turn, the same agent and launch as the studio's own critique. */
export function cliCritic(root: string, env: NodeJS.ProcessEnv = process.env): Critic {
  return async (report) => {
    const { start, ...deps } = cliDeps(root, env);
    if (!start) return { state: 'launch', agent: approverAgent(deps.settings) };
    return runCritic(report, { ...deps, start });
  };
}
