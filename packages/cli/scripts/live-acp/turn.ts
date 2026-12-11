/**
 * One turn of the live lane through the studio's own bridge code (`runAcpTurn`), in-process, with
 * a real permission channel answered by `toyAnswerer`: allow once for an edit whose paths are all
 * inside the toy folder, reject once for anything else. It keeps every call and answer, the bridge
 * lines, the agent's processes, and when a stop was asked, so the caller can judge the turn.
 */
import { readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { BridgeLine } from '../../src/commands/ui/chat/acp/lines.ts';
import type { AcpSpec } from '../../src/commands/ui/chat/acp/spec.ts';
import { runAcpTurn } from '../../src/commands/ui/chat/acp/turn.ts';
import {
  openPermissionChannel,
  type PermissionAnswer,
  type PermissionCall,
} from '../../src/commands/ui/chat/permission-channel.ts';

export interface Answered {
  tool: string;
  input: unknown;
  allow: boolean;
}

const fold = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path);

/** Whether a path, absolute or relative to the toy folder, is inside it. */
export function insideToy(toy: string, path: string): boolean {
  const from = relative(fold(resolve(toy)), fold(resolve(toy, path)));
  return from !== '' && !from.startsWith('..') && !isAbsolute(from);
}

/** Allow once for an edit inside the toy folder; reject once for anything else. */
export function toyAnswerer(toy: string) {
  return (call: PermissionCall): PermissionAnswer => {
    const input = (call.input ?? {}) as { paths?: unknown; file_path?: unknown };
    const paths = Array.isArray(input.paths) ? input.paths : [input.file_path];
    const allow =
      call.tool === 'Edit' &&
      paths.length > 0 &&
      paths.every((path) => typeof path === 'string' && insideToy(toy, path));
    return allow ? { allow } : { allow, message: 'Only edits inside the toy project are allowed.' };
  };
}

export interface TurnRun {
  spec: AcpSpec;
  prompt: string;
  answer: (call: PermissionCall) => PermissionAnswer;
  /**
   * Stops the turn at the agent's first update after the prompt, read from the turn's record as it
   * is written (the bridge holds a reply's text until the prompt ends).
   */
  stopAtUpdate?: boolean;
  /** Told every bridge line; returning true stops the turn (the token cap). */
  onLine?: (line: BridgeLine) => boolean | undefined;
  grace?: number;
}

export interface TurnOutcome {
  code: number;
  /** `done`, or the bridge's failure code. */
  end: string;
  session: string | null;
  lines: BridgeLine[];
  kinds: string[];
  answered: Answered[];
  /** From the stop being asked to the bridge's end, or null when nobody stopped it. */
  stopMs: number | null;
  /** The agent's processes still running after the turn. */
  left: number[];
  unreaped: boolean;
  ms: number;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Whether the record shows a session update from the agent after the prompt was sent. */
function updated(record: string): boolean {
  let text = '';
  try {
    text = readFileSync(record, 'utf8');
  } catch {
    return false;
  }
  const prompt = text.indexOf('"method":"session/prompt"');
  if (prompt < 0) return false;
  return text
    .slice(prompt)
    .split('\n')
    .some((line) => line.includes('"dir":"in"') && line.includes('"method":"session/update"'));
}

export async function runTurn(run: TurnRun): Promise<TurnOutcome> {
  const answered: Answered[] = [];
  const channel = openPermissionChannel(async (call) => {
    const answer = run.answer(call);
    answered.push({ tool: call.tool, input: call.input, allow: answer.allow });
    return answer;
  });
  const stop = new AbortController();
  let stopAt: number | null = null;
  const halt = () => {
    if (stopAt === null) stopAt = Date.now();
    stop.abort();
  };
  const lines: BridgeLine[] = [];
  const pids = new Set<number>();
  let unreaped = false;
  const started = Date.now();
  const watch =
    run.stopAtUpdate && run.spec.record
      ? setInterval(() => updated(run.spec.record as string) && halt(), 50)
      : null;
  const code = await runAcpTurn({ ...run.spec, channel: channel.path }, run.prompt, {
    write: (text) => {
      const line = JSON.parse(text) as BridgeLine;
      lines.push(line);
      if (run.onLine?.(line)) halt();
    },
    signal: stop.signal,
    env: process.env,
    started: (pid) => pids.add(pid),
    noted: (agent, descendants) => {
      for (const one of [agent, ...descendants]) pids.add(one.pid);
    },
    unreaped: () => {
      unreaped = true;
    },
    ...(run.grace ? { grace: run.grace } : {}),
  });
  const ended = Date.now();
  if (watch) clearInterval(watch);
  channel.close();
  const last = lines.at(-1) as Record<string, unknown> | undefined;
  const done = last && 'done' in last ? (last.done as { session: string }) : null;
  return {
    code,
    end: done ? 'done' : String((last as { fail?: string } | undefined)?.fail ?? 'none'),
    session: done?.session ?? null,
    lines,
    kinds: [...new Set(lines.flatMap((line) => Object.keys(line)))].sort(),
    answered,
    stopMs: stopAt === null ? null : ended - stopAt,
    left: [...pids].filter(alive),
    unreaped,
    ms: ended - started,
  };
}
