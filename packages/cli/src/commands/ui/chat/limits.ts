/**
 * The limits every turn keeps at every level, "Never ask" included: no reading folders of sign-ins
 * or keys, no deploy, no production settings, no `git push`, and no network download without a
 * person's click, no publishing a package or a release, and no shell write into the approval
 * records (`prototype/versions/`); a design turn on Autopilot makes no commit either. The
 * studio's hook (limits-hook.ts) runs this before each tool call; the permission mode never
 * decides them. Plain Node only: the hook runs it without the CLI.
 */
import { relative, resolve } from 'node:path';
import { folderWrite } from './approval-folders.ts';
import { approvalText } from './approval-text.ts';
import { approvalWrite } from './approval-writes.ts';
import {
  commandParts,
  ESCAPE,
  partWords,
  programName,
  type Reading,
  type Shell,
  type Unsure,
} from './command-parts.ts';
import { EXPRESSIONS, wrappedScripts } from './command-wrappers.ts';
import {
  commitText,
  commitWords,
  designAutopilot,
  designWork,
  type Turn,
} from './commit-limits.ts';
import { designDelete } from './design-deletes.ts';
import { subcommand, subcommandAt } from './git-words.ts';
import { mentionedLimit } from './limit-mentions.ts';
import { patternReach } from './limit-patterns.ts';
import { limitReason, limitText } from './limit-text.ts';
import { publishLimit } from './publish-limits.ts';
import { holdsSecrets } from './secret-folders.ts';
import { readsStdin } from './stdin-shells.ts';

export { limitReason, limitText, refusalLimit } from './limit-text.ts';

/** The limits a call is refused for at every level; a person can never allow them. */
export type RefusedKind =
  | 'secrets'
  | 'deploy'
  | 'push'
  | 'settings'
  | 'publish'
  | 'release'
  | 'approval'
  | 'commit';
export type LimitKind = RefusedKind | 'download' | 'unsure';
export interface Limit {
  /** `ask` sends the call to the person's Allow card; `deny` refuses it at every level. */
  decision: 'deny' | 'ask';
  kind: LimitKind;
  /** The refused part, as the agent wrote it. */
  part: string;
  /**
   * Why an `unsure` call asks: its text mentions a limit, a pattern in it could reach one, or the
   * reading could not follow it.
   */
  unsure?: Unsure | 'mention' | 'pattern';
  /** The limit an `unsure` call's text mentions or a pattern could reach (`git push`, `.ssh`). */
  mention?: string;
}

const SHELLS = new Map<string, Shell>([
  ['Bash', 'bash'],
  ['PowerShell', 'powershell'],
]);
const DOWNLOADS =
  /(?:^|[\s"'`=\\/])(?:curl|wget2?|aria2c|iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer)(?:\.exe)?(?=$|[\s"'`])/i;
const PRODUCTION =
  /(?:^|[\\/\s"'=])\.env\.(?:production|prod|staging)(?:\.[\w.-]*)?(?=$|[\s"'<>])/i;
/** How deep a shell inside a shell is still read: deeper ones are not ordinary commands. */
const DEPTH = 4;
/**
 * The reading's work budget, so the hook always answers well inside its 30 second timeout (a hook
 * that times out lets the call run): the longest command read, the characters parsed in all, the
 * time, and the scripts one part may hand on. Past any of them the person is asked.
 */
const TEXT_CAP = 20_000;
const STEP_CAP = 200_000;
const TIME_CAP = 50;
const WRAPPED_CAP = 32;

interface Check extends Reading {
  cwd: string;
  turn?: Turn;
  until: number;
  seen: Set<string>;
}
// Grep's pattern is a search, not a path; Glob's is a path.
const fileFields = (tool: string) => [
  'file_path',
  'path',
  'notebook_path',
  'glob',
  ...(tool === 'Glob' ? ['pattern'] : []),
];

/**
 * A path that names a folder of sign-ins or keys. Only the part below the folder it shares with
 * the turn's folder counts, so a product kept under such a folder still works.
 */
export function secretPath(path: string, cwd: string): boolean {
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const expanded = path.replace(/^~(?=$|[\\/])/, home);
  // Below the common folder only: from a sibling, `../../.ssh` still names `.ssh`.
  return holdsSecrets(relative(cwd, resolve(cwd, expanded)));
}

/** A word worth reading as a path: it has a separator, or starts like a hidden or home folder. */
const pathLike = (word: string) => /[\\/]/.test(word) || /^[.~]/.test(word);

/** A commit's or tag's message is words, not a command or a path: `git commit -m "…"`. */
function withoutMessages(words: string[]): string[] {
  const git = words.findIndex((word) => programName(word) === 'git');
  const sub = git < 0 ? undefined : subcommandAt(words, git + 1);
  if (sub?.name !== 'commit' && sub?.name !== 'tag') return words;
  const at = sub.at;
  return words.filter(
    (_, index) => index <= at || !/^(?:-[A-Za-z]*m|--message)$/.test(words[index - 1] ?? ''),
  );
}

function wordsLimit(words: string[], cwd: string, turn?: Turn): Omit<Limit, 'part'> | undefined {
  const names = words.map(programName);
  const checked = withoutMessages(words);
  if (checked.some((word) => pathLike(word) && secretPath(word, cwd)))
    return { decision: 'deny', kind: 'secrets' };
  if (checked.some((word) => PRODUCTION.test(word))) return { decision: 'deny', kind: 'settings' };
  const git = names.indexOf('git');
  // `git send-pack` is the plumbing under `git push`.
  const sub = git >= 0 ? subcommand(words, git + 1) : undefined;
  // `git subtree push` pushes too.
  const subtreePush =
    sub === 'subtree' && subcommand(words, words.indexOf('subtree', git) + 1) === 'push';
  if (sub === 'push' || sub === 'send-pack' || subtreePush)
    return { decision: 'deny', kind: 'push' };
  const ape = names.indexOf('ape');
  if (ape >= 0) {
    const next = subcommand(words, ape + 1);
    const server = next === 'server' && subcommand(words, words.indexOf('server', ape) + 1);
    if (next === 'deploy' || server === 'deploy') return { decision: 'deny', kind: 'deploy' };
  }
  const published = publishLimit(checked);
  if (published) return { decision: 'deny', kind: published };
  if (approvalWrite(checked, cwd) || (designWork(turn) && folderWrite(checked, cwd)))
    return { decision: 'deny', kind: 'approval' };
  if (designAutopilot(turn) && commitWords(words)) return { decision: 'deny', kind: 'commit' };
  if (checked.some((word) => DOWNLOADS.test(word))) return { decision: 'ask', kind: 'download' };
  // `certutil -urlcache` fetches a URL; its other uses read local files.
  if (names.includes('certutil') && words.some((word) => /^[-/]urlcache$/i.test(word)))
    return { decision: 'ask', kind: 'download' };
}

/**
 * One part's limits: its words as written (a Windows path keeps its backslashes) and with the
 * shell's escapes read (`git p\ush` is `git push`), and every script it hands to another shell.
 */
function partLimits(part: string, check: Check, shell: Shell, depth: number): Limit[] {
  const raw = partWords(part);
  const plain = partWords(part, ESCAPE[shell]);
  const own = wordsLimit(raw, check.cwd, check.turn) ?? wordsLimit(plain, check.cwd, check.turn);
  if (readsStdin(plain)) check.unsure ??= 'stdin';
  if (plain.some((word) => EXPRESSIONS.has(programName(word)))) check.unsure ??= 'expression';
  const wrapped = depth < DEPTH ? wrappedScripts(plain, WRAPPED_CAP) : [];
  if (wrapped.length > WRAPPED_CAP) check.unsure = 'budget';
  const inner = wrapped.slice(0, WRAPPED_CAP).flatMap(({ script, shell: inside }) => {
    // The same script handed on twice is read once.
    const key = `${inside}\0${script}`;
    if (check.seen.has(key)) return [];
    check.seen.add(key);
    // A handed-on script's text is read too: an encoded one never showed it in the command.
    const text = fallback(script, inside, check.cwd, check.turn);
    if (text?.decision === 'deny') return [{ ...text, part }];
    return [
      ...(text ? [{ ...text, part }] : []),
      ...commandLimits(script, check, inside, depth + 1),
    ];
  });
  return [...(own ? [{ ...own, part }] : []), ...inner];
}

function commandLimits(command: string, check: Check, shell: Shell, depth = 0): Limit[] {
  if (check.steps > STEP_CAP || Date.now() > check.until) {
    check.unsure = 'budget';
    return [];
  }
  return commandParts(command, shell, check).flatMap((part) =>
    partLimits(part, check, shell, depth),
  );
}

/**
 * The text fallbacks for a write into the approval records (refused, or asked when every part
 * only reads) and a design turn's commit on Autopilot (asked).
 */
function fallback(command: string, shell: Shell, cwd: string, turn?: Turn): Limit | undefined {
  const ask = (mention: string): Limit => ({
    decision: 'ask',
    kind: 'unsure',
    part: command,
    unsure: 'mention',
    mention,
  });
  const approval = approvalText(command, shell, cwd, designWork(turn));
  if (approval === 'deny') return { decision: 'deny', kind: 'approval', part: command };
  if (approval) return ask('prototype/versions');
  const commit = designAutopilot(turn) ? commitText(command, shell) : undefined;
  if (commit === 'deny') return { decision: 'deny', kind: 'commit', part: command };
  if (commit) return ask('git commit');
}

/**
 * A shell command's first limit: what the parse refuses, then what it asks; when it found
 * neither, a reading it could not follow, or a limit the text still mentions, asks the person.
 */
function shellLimit(command: string, cwd: string, shell: Shell, turn?: Turn): Limit | undefined {
  const check: Check = { cwd, turn, steps: 0, until: Date.now() + TIME_CAP, seen: new Set() };
  if (command.length > TEXT_CAP) check.unsure = 'budget';
  else {
    const text = fallback(command, shell, cwd, turn);
    const limits = [...commandLimits(command, check, shell), ...(text ? [text] : [])];
    const found = limits.find((limit) => limit.decision === 'deny') ?? limits[0];
    if (found) return found;
  }
  const named = command.length > TEXT_CAP ? undefined : mentionedLimit(command, cwd);
  const reach = named || check.unsure ? undefined : patternReach(command, check, STEP_CAP);
  const mention = named ?? reach;
  const unsure = check.unsure ?? (named ? 'mention' : reach ? 'pattern' : undefined);
  if (!unsure) return;
  return {
    decision: 'ask',
    kind: 'unsure',
    part: command,
    unsure,
    ...(mention ? { mention } : {}),
  };
}

/**
 * The first limit a tool call crosses, refusals before asks; nothing when it crosses none. The
 * turn, when known, adds the limits only some turns keep (a design turn's commit on Autopilot).
 */
export function crossedLimit(
  tool: string,
  input: unknown,
  cwd: string,
  turn?: Turn,
): Limit | undefined {
  const fields = (input ?? {}) as Record<string, unknown>;
  const shell = SHELLS.get(tool);
  if (shell) {
    return shellLimit(typeof fields.command === 'string' ? fields.command : '', cwd, shell, turn);
  }
  for (const field of fileFields(tool)) {
    const value = fields[field];
    if (typeof value !== 'string' || !value) continue;
    if (secretPath(value, cwd)) return { decision: 'deny', kind: 'secrets', part: value };
    if (PRODUCTION.test(value)) return { decision: 'deny', kind: 'settings', part: value };
  }
  if (tool === 'WebFetch' && typeof fields.url === 'string')
    return { decision: 'ask', kind: 'download', part: fields.url };
}

/**
 * The hook's answer to one call: a crossed limit, a design turn's delete inside `design/` or
 * `prototype/` (allowed), or nothing. A call it cannot read is refused, so a broken call never
 * slips past the limits.
 */
export function hookAnswer(
  text: string,
  work: string,
  level = '',
): { decision: 'allow' | 'deny' | 'ask'; reason: string } | undefined {
  let call: { tool_name?: unknown; tool_input?: unknown; cwd?: unknown };
  try {
    call = JSON.parse(text);
  } catch {
    return { decision: 'deny', reason: limitText('limits.unreadable') };
  }
  const tool = typeof call.tool_name === 'string' ? call.tool_name : '';
  const cwd = typeof call.cwd === 'string' && call.cwd ? call.cwd : process.cwd();
  const limit = crossedLimit(tool, call.tool_input, cwd, { work, level });
  if (limit) return { decision: limit.decision, reason: limitReason(limit) };
  const command = (call.tool_input as { command?: unknown } | undefined)?.command;
  if (work === 'design' && SHELLS.has(tool) && typeof command === 'string')
    if (designDelete(command, cwd)) return { decision: 'allow', reason: '' };
}
