// One fresh, read-only agent turn outside any chat (0.8.43, S3d): a new session every time (never a
// resume), no hooks and no MCP servers, and only reads allowed. The studio keeps its answer, once
// fresh-secrets.ts finds no secret value in it; the turn itself writes nothing. Claude Code runs in
// its `dontAsk` mode, which refuses every call not listed; Codex in its own read-only sandbox
// (fresh-codex.ts).
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AgentEffort } from '@buffcore/contracts/workbench';
import type { Start } from '../runner.ts';
import { stopTree } from '../runner.ts';
import { stdinInput } from './attachments.ts';
import { secretReads } from './claude-permissions.ts';
import { AGENT_DEFS } from './defs.ts';
import { type FreshAgent, freshCodexArgs } from './fresh-codex.ts';
import { leakedSecret } from './fresh-secrets.ts';
import { openFreshSettings, settingDenies } from './fresh-settings.ts';
import { scrubLaunchIds } from './launch-ids.ts';
import { claudeAdapter } from './parse-claude.ts';
import { codexAdapter } from './parse-codex.ts';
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
/** This CLI's own bin, which a builder's package.json script cannot replace. */
export const OWN_BIN = fileURLToPath(new URL('../../../../bin/ape.mjs', import.meta.url));
/** The Autopilot loop's critique (S4) runs the checks only through this CLI's own bin. */
export const LOOP_CHECKS = [`node "${OWN_BIN}" design check`, `node "${OWN_BIN}" i18n check`];
/** Every tool that writes, runs or reaches out, or starts another agent; reads stay. */
const WRITES = ['Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task', 'Agent'];
export interface FreshLaunch {
  /** The agent that takes the turn; Claude Code when absent. */
  agent?: FreshAgent;
  /** The product folder the turn reads. */
  folder: string;
  prompt: string;
  model?: string;
  effort?: AgentEffort;
  /** The critique may run the design and i18n checks; the review runs nothing. */
  checks?: boolean;
  /**
   * The Autopilot loop's critique turn (S4): its checks run only through this CLI's own bin, and it
   * may not read design/critique.md, which the building agent can write. The studio's own critique
   * keeps `pnpm ape` and its file, as before.
   */
  loop?: boolean;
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
  /** The new session the turn ran in, from its own lines (an approver proves it is not the builder). */
  session?: string;
  /** The secret file whose value the answer held: the answer was dropped (fresh-secrets.ts). */
  secret?: string;
}

/** The read-only arguments for one fresh Claude turn. */
export function freshArgs(launch: FreshLaunch, settings: string): string[] {
  const turn = AGENT_DEFS.find((def) => def.id === 'claude')?.turn;
  if (!turn) throw new Error('claude has no headless turn');
  const checks = launch.checks
    ? (launch.loop ? LOOP_CHECKS : CRITIQUE_CHECKS).flatMap((command) => [
        `Bash(${command})`,
        `PowerShell(${command})`,
      ])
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
    ...(launch.loop ? ['Read(//**/design/critique.md)', 'Read(design/critique.md)'] : []),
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
  /** Remove the turn's settings file now (once), for a stopped child that never closes. */
  release?: () => void;
}

/** Start one fresh turn; its result never rejects (a failure has no text). */
export function runFresh(start: Start, launch: FreshLaunch): FreshRun {
  const started = Date.now();
  const seconds = () => Math.max(0, Math.floor((Date.now() - started) / 1000));
  // Hooks stay off through the inline JSON a 0.8.41 planning launch carried too.
  const agent = launch.agent ?? 'claude';
  const none = { value: PLANNING_SETTINGS, close: () => {} };
  // A Codex turn carries its limits in its arguments; only Claude's need a settings file.
  const settings = launch.host || agent !== 'claude' ? none : openFreshSettings(launch.home);
  let args: string[];
  try {
    // Codex's arguments name the folder's real path: a folder that is gone is no launch.
    args = agent === 'codex' ? freshCodexArgs(launch) : freshArgs(launch, settings.value);
  } catch {
    settings.close();
    return { result: Promise.resolve({ seconds: seconds() }) };
  }
  const allowed = launchArguments(args);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    allowed();
    settings.close();
  };
  let child: ChildProcess;
  try {
    child = start({ program: 'pnpm', args: ['exec', agent, ...args], json: true }, launch.folder);
  } catch {
    release();
    return { result: Promise.resolve({ seconds: seconds() }) };
  }
  const result = new Promise<FreshResult>((done) => {
    const adapter = agent === 'codex' ? codexAdapter() : claudeAdapter();
    let finished = agent === 'claude';
    let pending = '';
    let answer: string | undefined;
    let last: string | undefined;
    let failed = false;
    let session: string | undefined;
    const line = (text: string) => {
      const record = jsonLine(text);
      if (typeof record.session_id === 'string') session ??= record.session_id;
      if (record.type === 'result') {
        if (record.is_error === true || record.subtype !== 'success') failed = true;
        else if (typeof record.result === 'string') answer = record.result;
      }
      for (const event of adapter.parse(text)) {
        if (event.kind === 'text') last = event.text;
        if (event.kind === 'error') failed = true;
        // Codex names its session on its first line and ends a finished turn with `done`.
        if (event.kind === 'done') {
          finished = true;
          if (event.session) session ??= event.session;
        }
      }
    };
    // Nothing reads the child's errors, but a full pipe would stall it: they are drained.
    child.stderr?.resume();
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
      const said = failed || !finished || code !== 0 ? undefined : (answer ?? last);
      // An answer that quotes a secret value is never kept, shown or passed on.
      const secret = said?.trim() ? leakedSecret(launch.folder, said, launch.home) : undefined;
      const text = secret ? undefined : said;
      done({
        ...(text?.trim() ? { text: scrubLaunchIds(text) } : {}),
        ...(secret ? { secret } : {}),
        ...(session ? { session } : {}),
        seconds: seconds(),
      });
    };
    child.once('error', () => end(1));
    child.once('close', (code) => end(code));
  });
  child.stdin?.on('error', () => {});
  child.stdin?.end(stdinInput(agent, launch.prompt + codexChecks(agent, launch.checks), []));
  return { child, result, release };
}

/**
 * Codex's sandbox lets any command run that reads only, so its prompt names the same two checks as
 * the loop's Claude critique, or none. The sandbox, not this line, keeps the turn read-only.
 */
function codexChecks(agent: FreshAgent, checks?: boolean): string {
  if (agent !== 'codex') return '';
  if (!checks) return '\nRun no command.';
  return `\nRun no command except these two checks, exactly: ${LOOP_CHECKS.map((check) => `\`${check}\``).join(' and ')}.`;
}

/** Stop a fresh turn's process tree. */
export function stopFresh(run: FreshRun, stop = stopTree): void {
  if (run.child) stop(run.child, true);
}
