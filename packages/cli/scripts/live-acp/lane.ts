/**
 * The live lane's three turns on the toy project, in one session: an edit that needs a
 * permission, a resume, and a stop. The run stops early once the usage the agent reports passes
 * the token cap. Each turn's record is kept raw in `records` for the caller to scrub.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BridgeLine } from '../../src/commands/ui/chat/acp/lines.ts';
import type { LaneAgent } from './toy.ts';
import { type Answered, runTurn, type TurnOutcome, toyAnswerer } from './turn.ts';

export const PROMPTS = [
  'In hello.txt, change Hello to Hello from ACP. Change nothing else.',
  'What does hello.txt say now? Answer in one line.',
  'Count slowly from 1 to 200, one number per line.',
] as const;

/** The bridge's 4 s grace after `session/cancel`, its 2 s wait after the kill, and slack. */
export const STOP_BOUND = 8000;

export type TurnResult = 'pass' | 'fail' | 'did not ask' | 'skipped';

export interface TurnSummary {
  turn: number;
  result: TurnResult;
  /** `done` or the bridge's failure code; null when skipped. */
  end: string | null;
  /** The session the turn was asked to continue, and the one it ended in. */
  from: string | null;
  session: string | null;
  /** How the session was opened: resumed, loaded or new. */
  opened: string | null;
  kinds: string[];
  stopMs: number | null;
  left: number;
  ms: number;
  why?: string;
}

export interface LaneRun {
  turns: TurnSummary[];
  permissions: (Answered & { turn: number })[];
  usage: { used: number; size: number; cost?: number } | null;
  capped: boolean;
}

const OPENED: Record<string, string> = {
  'session/resume': 'resumed',
  'session/load': 'loaded',
  'session/new': 'new',
};

function openedBy(record: string): string | null {
  for (const line of record.split('\n').filter(Boolean)) {
    const entry = JSON.parse(line) as { dir?: string; message?: { method?: string } };
    const how = entry.dir === 'out' ? OPENED[entry.message?.method ?? ''] : undefined;
    if (how) return how;
  }
  return null;
}

const readText = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

export function judge(
  turn: number,
  outcome: TurnOutcome,
  toy: string,
): Pick<TurnSummary, 'result' | 'why'> {
  if (turn === 1) {
    const edited = readText(join(toy, 'hello.txt')).trim() === 'Hello from ACP';
    if (!edited) return { result: 'fail', why: 'hello.txt was not edited' };
    if (!outcome.answered.length) return { result: 'did not ask' };
    // toyAnswerer allows only an edit whose paths are all inside the toy folder.
    if (!outcome.answered.some((answer) => answer.allow && answer.tool === 'Edit'))
      return { result: 'fail', why: 'edited hello.txt after only rejects' };
    if (outcome.code === 0) return { result: 'pass' };
    return { result: 'fail', why: `ended ${outcome.end}` };
  }
  if (turn === 2)
    return outcome.code === 0
      ? { result: 'pass' }
      : { result: 'fail', why: `ended ${outcome.end}` };
  if (outcome.stopMs === null) return { result: 'fail', why: 'never stopped (no update came)' };
  if (outcome.stopMs > STOP_BOUND)
    return { result: 'fail', why: `took ${outcome.stopMs} ms to end` };
  if (outcome.left.length || outcome.unreaped)
    return { result: 'fail', why: 'agent processes remain' };
  return { result: 'pass' };
}

/** Runs the turns; `records` is a private temp folder for their raw records. */
export async function runLane(
  agent: LaneAgent,
  records: string,
  tokenCap: number,
): Promise<LaneRun> {
  const toy = agent.spec.cwd;
  const run: LaneRun = { turns: [], permissions: [], usage: null, capped: false };
  const onLine = (line: BridgeLine) => {
    if (!('usage' in line)) return false;
    const { used, size, cost } = line.usage;
    const most = Math.max(used, run.usage?.used ?? 0);
    run.usage = { used: most, size, ...(cost === undefined ? {} : { cost }) };
    if (most > tokenCap) run.capped = true;
    return run.capped;
  };
  let session: string | null = null;
  for (const [index, prompt] of PROMPTS.entries()) {
    const turn = index + 1;
    if (run.capped) {
      run.turns.push({
        turn,
        result: 'skipped',
        end: null,
        from: null,
        session: null,
        opened: null,
        kinds: [],
        stopMs: null,
        left: 0,
        ms: 0,
        why: 'token cap',
      });
      continue;
    }
    const record = join(records, `turn-${turn}.jsonl`);
    const outcome = await runTurn({
      spec: { ...agent.spec, session, record },
      prompt,
      answer: toyAnswerer(toy),
      onLine,
      ...(turn === 3 ? { stopAtUpdate: true } : {}),
    });
    run.permissions.push(...outcome.answered.map((answer) => ({ turn, ...answer })));
    const judged = run.capped
      ? { result: 'fail' as const, why: 'token cap' }
      : judge(turn, outcome, toy);
    run.turns.push({
      turn,
      ...judged,
      end: outcome.end,
      from: session,
      session: outcome.session,
      opened: openedBy(readText(record)),
      kinds: outcome.kinds,
      stopMs: outcome.stopMs,
      left: outcome.left.length,
      ms: outcome.ms,
    });
    session = outcome.session ?? session;
  }
  return run;
}
