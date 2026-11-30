// The workbench's child processes: each command it runs, and the dev stack. Each keeps the end
// of its output; a command's result is read when it exits.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { CommandRun } from '@buffcore/admin-shell/workbench';
import type { Chat } from '@buffcore/contracts/workbench';
import { runningCli } from '../../bundled.ts';
import type { TurnPerson } from './chat/person.ts';
import { commandEnvironment } from './command-environment.ts';
import { watchCommand } from './command-output.ts';
import { type CommandSpec, jsonOf, resultOf } from './commands.ts';
import {
  captureRecordedRun,
  type DiagnosticRun,
  launchSnapshot,
  type StoredRuns,
} from './snapshot-diagnostics.ts';
import { snapshotRun } from './snapshot-problems.ts';

/** Private launch context, supplied only for agent turns. */
export interface AgentTurn {
  chatId: string;
  agent: Chat['agent'];
  purpose: 'send' | 'resume' | 'permission';
  person?: TurnPerson;
}
/** How a child is started: hosts may supply their own containment and credentials. */
export type Start = (spec: CommandSpec, cwd: string, turn?: AgentTurn) => ChildProcess;

/** This CLI, as a child: the same `ape` (source or published) that runs the workbench. */
export const startChild: Start = (spec, cwd) => {
  const [file, args] =
    spec.program === 'ape'
      ? [process.execPath, [join(runningCli(), 'bin', 'ape.mjs'), ...spec.args]]
      : spec.program === 'shell'
        ? [spec.args[0] as string, []]
        : ['pnpm', spec.args];
  return spawn(file, args, {
    cwd,
    // pnpm is a .cmd on Windows, which only a shell runs; its arguments are fixed words.
    shell: spec.program === 'shell' || (spec.program === 'pnpm' && process.platform === 'win32'),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...(spec.environment ?? process.env),
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      APE_SNAPSHOT_VALIDATION_COMMIT: spec.validationCommit,
      APE_SNAPSHOT_RUN_ID: spec.snapshotRunId,
      APE_PROTOTYPE_REVIEW_PROOF: spec.reviewProof ? JSON.stringify(spec.reviewProof) : undefined,
    },
  });
};

function checkScope(spec: CommandSpec, cwd: string) {
  const snapshot =
    spec.program === 'ape' && spec.args[0] === 'prototype' && spec.args[1] === 'snapshot';
  const guarded =
    !!spec.reviewProof ||
    !!spec.validationCommit ||
    (spec.program === 'ape' &&
      ((spec.args[0] === 'change' && spec.args.includes('--check')) ||
        (spec.args[0] === 'prototype' && ['snapshot', 'compare'].includes(spec.args[1] ?? ''))));
  return guarded
    ? commandEnvironment(
        spec.cwd ?? cwd,
        spec.environment ?? process.env,
        !!spec.validationCommit || snapshot,
      )
    : undefined;
}

/** A child and its children, gone (on Windows a shell's children outlive it otherwise). */
export function stopTree(child: ChildProcess, group = false, force = false): void {
  if (!child.pid || (!group && child.exitCode !== null)) return;
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else if (!group) {
    if (force) child.kill('SIGKILL');
    else child.kill();
  } else if (force) signalGroup(child.pid, 'SIGKILL');
  else {
    signalGroup(child.pid, 'SIGTERM');
    setTimeout(() => signalGroup(child.pid as number, 'SIGKILL'), 3000).unref();
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    /* Gone groups and a repeated Stop are harmless. */
  }
}

const LINES = 60;
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing colour codes is the point
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

/** The end of a process's output: its last lines, without colour codes. */
export class Tail {
  private text = '';
  add(chunk: Buffer | string): void {
    this.text = `${this.text}${String(chunk).replace(ANSI, '').replaceAll('\r\n', '\n')}`
      .split('\n')
      .slice(-LINES)
      .join('\n');
  }
  toString(): string {
    return this.text.trim();
  }
}

/** Run commands by id, one at a time per id, and keep each one's last result. */
export class Runner {
  private readonly runs = new Map<string, CommandRun | DiagnosticRun>();
  readonly cwd: string;
  private readonly start: Start;
  private readonly now: () => number;
  private readonly kill: typeof stopTree;

  constructor(
    cwd: string,
    start: Start = startChild,
    now: () => number = Date.now,
    kill: typeof stopTree = stopTree,
  ) {
    this.cwd = cwd;
    this.start = start;
    this.now = now;
    this.kill = kill;
  }

  /** False when that command is running already. */
  run(id: string, spec: CommandSpec, onEnd?: () => void, signal?: AbortSignal): boolean {
    if (signal?.aborted || this.runs.get(id)?.state === 'running') return false;
    const began = this.now();
    if (snapshotRun(id, spec)) {
      this.runs.set(id, captureRecordedRun(this.cwd, { state: 'running' }));
      launchSnapshot(
        this.start,
        spec,
        this.cwd,
        (run) => {
          this.runs.set(id, { ...run, durationMs: this.now() - began });
        },
        (running) => this.kill(running, false, true),
        onEnd,
        signal,
        id.split(':')[0] === 'change'
          ? 'change'
          : id.split(':')[0] === 'compare'
            ? 'compare'
            : undefined,
        id,
      );
      return true;
    }
    return this.runGeneral(id, spec, began, onEnd, signal);
  }

  private runGeneral(
    id: string,
    spec: CommandSpec,
    began: number,
    onEnd?: () => void,
    signal?: AbortSignal,
  ): boolean {
    let scope: ReturnType<typeof commandEnvironment> | undefined;
    try {
      scope = checkScope(spec, this.cwd);
    } catch (error) {
      this.record(id, { state: 'failed', output: (error as Error).message });
      onEnd?.();
      return true;
    }
    const child = this.start(
      scope ? { ...spec, environment: scope.environment } : spec,
      spec.cwd ?? this.cwd,
    );
    const redact = scope?.redact;
    this.runs.set(id, { state: 'running' });
    watchCommand(
      child,
      spec,
      {
        complete: (code, json, output) => {
          const tail = new Tail();
          tail.add(output);
          this.complete(id, code, json, tail, began);
        },
        end: onEnd,
        progress: (output) => {
          const tail = new Tail();
          tail.add(output);
          this.update(id, tail);
        },
        kill: (running) => this.kill(running, false, true),
      },
      redact,
      signal,
      scope?.hidden,
    );
    return true;
  }

  private complete(id: string, code: number, json: string, tail: Tail, began: number): void {
    const error = jsonOf(json)?.error;
    if (typeof error === 'string') tail.add(`\n${error}`);
    const result = resultOf(id, code, json);
    const output = [result.output, tail.toString()].filter(Boolean).join('\n');
    this.runs.set(id, {
      ...result,
      durationMs: this.now() - began,
      ...(output ? { output } : {}),
    });
  }

  private update(id: string, tail: Tail): void {
    const output = tail.toString();
    if (this.runs.get(id)?.state === 'running' && output)
      this.runs.set(id, { state: 'running', output });
  }

  all(): StoredRuns {
    return Object.fromEntries(this.runs);
  }

  /** Internal results shared by the snapshot, retry and merge commands. */
  record(id: string, result?: CommandRun | DiagnosticRun): void {
    if (result)
      this.runs.set(
        id,
        snapshotRun(id) ? captureRecordedRun(this.cwd, result, id.startsWith('compare')) : result,
      );
    else this.runs.delete(id);
  }
}
