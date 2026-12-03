// One fresh, read-only agent turn outside any chat (0.8.43): a new session every time (never a
// resume), no hooks and no MCP servers, and only reads allowed. The studio keeps its answer; the
// turn itself writes nothing. Claude Code only: its `dontAsk` mode refuses every call not listed.
import type { ChildProcess } from 'node:child_process';
import type { AgentEffort } from '@buffcore/contracts/workbench';
import type { Start } from '../runner.ts';
import { stopTree } from '../runner.ts';
import { stdinInput } from './attachments.ts';
import { secretReads } from './claude-permissions.ts';
import { AGENT_DEFS } from './defs.ts';
import { openFreshSettings, settingDenies } from './fresh-settings.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import { claudeAdapter } from './parse-claude.ts';
import { COMMENT_PATH, PLANNING_SETTINGS } from './permissions.ts';
import { PLANNING_LIMITS } from './planning-limits.ts';
import { jsonLine } from './prompt.ts';
import { launchArguments } from './turn-guard.ts';
import { turnOverrides } from './turn-overrides.ts';

/**
 * Checks the critique may run, exactly as written: no prefix rule, so no added argument or
 * redirection to a file matches. The review runs none.
 */
const CRITIQUE_CHECKS = ['pnpm ape design check', 'pnpm ape i18n check'];
/** Every tool that writes, runs or reaches out, or starts another agent; reads stay. */
const WRITES = ['Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task', 'Agent'];
export interface FreshLaunch {
  /** The product folder the turn reads. */
  folder: string;
  prompt: string;
  model?: string;
  effort?: AgentEffort;
  /** The critique may run the design and i18n checks; the review runs nothing. */
  checks?: boolean;
  /** The person's home, whose Claude settings give their denies and sign-in (tests set it). */
  home?: string;
  /**
   * The host's launcher starts the turn (host-launched.ts): only arguments a 0.8.41 launch carried,
   * so no settings file and no `--setting-sources=`; the launcher decides which settings load.
   */
  host?: boolean;
}

export interface FreshResult {
  /** The agent's final answer; absent when the turn failed. */
  text?: string;
  seconds: number;
}

/** The read-only arguments for one fresh Claude turn. */
export function freshArgs(launch: FreshLaunch, settings: string): string[] {
  const turn = AGENT_DEFS.find((def) => def.id === 'claude')?.turn;
  if (!turn) throw new Error('claude has no headless turn');
  const checks = launch.checks
    ? CRITIQUE_CHECKS.flatMap((command) => [`Bash(${command})`, `PowerShell(${command})`])
    : [];
  return [
    ...turn.start,
    '--permission-mode',
    'dontAsk',
    // No user, project or local settings: their allow rules could widen what dontAsk runs.
    ...(launch.host ? [] : ['--setting-sources=']),
    '--settings',
    settings,
    '--allowedTools',
    'Read',
    'Glob',
    'Grep',
    ...checks,
    '--disallowedTools',
    ...WRITES,
    ...(launch.checks ? [] : ['Bash', 'PowerShell']),
    `Read(//**/${COMMENT_PATH}/**)`,
    ...secretReads(launch.folder),
    ...PLANNING_LIMITS,
    ...(launch.host ? [] : settingDenies(launch.folder, launch.home)),
    ...turnOverrides('claude', { model: launch.model, effort: launch.effort }).args,
    ...turn.stdin,
  ];
}

/** A running fresh turn: its child, to stop it, and its result. */
export interface FreshRun {
  child?: ChildProcess;
  result: Promise<FreshResult>;
}

/** Start one fresh turn; its result never rejects (a failure has no text). */
export function runFresh(start: Start, launch: FreshLaunch): FreshRun {
  const started = Date.now();
  const seconds = () => Math.max(0, Math.floor((Date.now() - started) / 1000));
  // Hooks stay off through the inline JSON a 0.8.41 planning launch carried too.
  const settings = launch.host
    ? { value: PLANNING_SETTINGS, close: () => {} }
    : openFreshSettings(launch.home);
  const args = freshArgs(launch, settings.value);
  const allowed = launchArguments(args);
  const release = () => {
    allowed();
    settings.close();
  };
  let child: ChildProcess;
  try {
    child = start(
      { program: 'pnpm', args: ['exec', 'claude', ...args], json: true },
      launch.folder,
    );
  } catch {
    release();
    return { result: Promise.resolve({ seconds: seconds() }) };
  }
  const result = new Promise<FreshResult>((done) => {
    const adapter = claudeAdapter();
    let pending = '';
    let answer: string | undefined;
    let last: string | undefined;
    let failed = false;
    const line = (text: string) => {
      const record = jsonLine(text);
      if (record.type === 'result') {
        if (record.is_error === true || record.subtype !== 'success') failed = true;
        else if (typeof record.result === 'string') answer = record.result;
      }
      for (const event of adapter.parse(text)) {
        if (event.kind === 'text') last = event.text;
        if (event.kind === 'error') failed = true;
      }
    };
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop() ?? '';
      for (const text of lines) if (text.trim()) line(text);
    });
    let ended = false;
    const end = (code: number | null) => {
      if (ended) return;
      ended = true;
      release();
      if (pending.trim()) line(pending);
      const text = failed || code !== 0 ? undefined : (answer ?? last);
      done({ ...(text?.trim() ? { text: scrubLaunchIds(text) } : {}), seconds: seconds() });
    };
    child.once('error', () => end(1));
    child.once('close', (code) => end(code));
  });
  child.stdin?.on('error', () => {});
  child.stdin?.end(stdinInput('claude', launch.prompt, []));
  return { child, result };
}

/** Stop a fresh turn's process tree. */
export function stopFresh(run: FreshRun, stop = stopTree): void {
  if (run.child) stop(run.child, true);
}
