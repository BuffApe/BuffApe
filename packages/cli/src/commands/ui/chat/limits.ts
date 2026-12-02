/**
 * The limits every turn keeps at every level, "Never ask" included: no reading folders of sign-ins
 * or keys, no deploy, no production settings, no `git push`, and no network download without a
 * person's click, and no publishing a package or a release. The studio's hook (limits-hook.ts) runs this before each tool call; the
 * permission mode never decides them. Plain Node only: the hook runs it without the CLI.
 */
import { relative, resolve } from 'node:path';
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
import { designDelete } from './design-deletes.ts';
import { mentionedLimit } from './limit-mentions.ts';
import { patternReach } from './limit-patterns.ts';
import { en } from './limits.en.ts';
import { es } from './limits.es.ts';
import { publishLimit } from './publish-limits.ts';
import { holdsSecrets } from './secret-folders.ts';
import { readsStdin } from './stdin-shells.ts';

/** The limits a call is refused for at every level; a person can never allow them. */
export type RefusedKind = 'secrets' | 'deploy' | 'push' | 'settings' | 'publish' | 'release';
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

// Git's options before the subcommand that take the next word as their value.
const VALUED = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--attr-source',
]);

/** The first word after `from` that is not an option (or an option's value), and its index. */
function subcommandAt(words: string[], from: number): { name: string; at: number } | undefined {
  for (let index = from; index < words.length; index++) {
    const word = words[index] as string;
    if (VALUED.has(word)) index++;
    else if (!word.startsWith('-')) return { name: word.toLowerCase(), at: index };
  }
}
const subcommand = (words: string[], from: number) => subcommandAt(words, from)?.name;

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

function wordsLimit(words: string[], cwd: string): Omit<Limit, 'part'> | undefined {
  const names = words.map(programName);
  const checked = withoutMessages(words);
  if (checked.some((word) => pathLike(word) && secretPath(word, cwd)))
    return { decision: 'deny', kind: 'secrets' };
  if (checked.some((word) => PRODUCTION.test(word))) return { decision: 'deny', kind: 'settings' };
  const git = names.indexOf('git');
  // `git send-pack` is the plumbing under `git push`.
  const sub = git >= 0 ? subcommand(words, git + 1) : undefined;
  if (sub === 'push' || sub === 'send-pack') return { decision: 'deny', kind: 'push' };
  const ape = names.indexOf('ape');
  if (ape >= 0) {
    const next = subcommand(words, ape + 1);
    const server = next === 'server' && subcommand(words, words.indexOf('server', ape) + 1);
    if (next === 'deploy' || server === 'deploy') return { decision: 'deny', kind: 'deploy' };
  }
  const published = publishLimit(checked);
  if (published) return { decision: 'deny', kind: published };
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
  const own = wordsLimit(raw, check.cwd) ?? wordsLimit(plain, check.cwd);
  if (readsStdin(plain)) check.unsure ??= 'stdin';
  if (plain.some((word) => EXPRESSIONS.has(programName(word)))) check.unsure ??= 'expression';
  const wrapped = depth < DEPTH ? wrappedScripts(plain, WRAPPED_CAP) : [];
  if (wrapped.length > WRAPPED_CAP) check.unsure = 'budget';
  const inner = wrapped.slice(0, WRAPPED_CAP).flatMap(({ script, shell: inside }) => {
    // The same script handed on twice is read once.
    const key = `${inside}\0${script}`;
    if (check.seen.has(key)) return [];
    check.seen.add(key);
    return commandLimits(script, check, inside, depth + 1);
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
 * A shell command's first limit: what the parse refuses, then what it asks; when it found
 * neither, a reading it could not follow, or a limit the text still mentions, asks the person.
 */
function shellLimit(command: string, cwd: string, shell: Shell): Limit | undefined {
  const check: Check = { cwd, steps: 0, until: Date.now() + TIME_CAP, seen: new Set() };
  if (command.length > TEXT_CAP) check.unsure = 'budget';
  else {
    const limits = commandLimits(command, check, shell);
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

/** The first limit a tool call crosses, refusals before asks; nothing when it crosses none. */
export function crossedLimit(tool: string, input: unknown, cwd: string): Limit | undefined {
  const fields = (input ?? {}) as Record<string, unknown>;
  const shell = SHELLS.get(tool);
  if (shell) {
    return shellLimit(typeof fields.command === 'string' ? fields.command : '', cwd, shell);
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

const catalogs = { en, es } as const;
const REFUSED: RefusedKind[] = ['secrets', 'deploy', 'push', 'settings', 'publish', 'release'];

/**
 * The limit a refused call's result names: the hook's own sentence for it, in either language,
 * came back as the result. Nothing when it names none.
 */
export function refusalLimit(text: string): RefusedKind | undefined {
  return REFUSED.find((kind) =>
    Object.values(catalogs).some((words) =>
      text.includes(words[`limits.${kind}`].replace('`{part}`', '')),
    ),
  );
}
/** The agent's words in the turn's language (LANG), with `{name}` values filled in. */
export function limitText(key: keyof typeof en, values: Record<string, string> = {}): string {
  const locale = (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
    .slice(0, 2)
    .toLowerCase();
  const words = catalogs[locale === 'es' ? 'es' : 'en'];
  return words[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
}

/** The sentence the agent reads for a crossed limit: it names the refused part. */
export const limitReason = (limit: Limit) =>
  limit.kind === 'unsure'
    ? limitText(`limits.unsure.${limit.unsure ?? 'mention'}`, { mention: limit.mention ?? '' })
    : limitText(`limits.${limit.kind}`, { part: limit.part.slice(0, 200) });

/**
 * The hook's answer to one call: a crossed limit, a design turn's delete inside `design/` or
 * `prototype/` (allowed), or nothing. A call it cannot read is refused, so a broken call never
 * slips past the limits.
 */
export function hookAnswer(
  text: string,
  work: string,
): { decision: 'allow' | 'deny' | 'ask'; reason: string } | undefined {
  let call: { tool_name?: unknown; tool_input?: unknown; cwd?: unknown };
  try {
    call = JSON.parse(text);
  } catch {
    return { decision: 'deny', reason: limitText('limits.unreadable') };
  }
  const tool = typeof call.tool_name === 'string' ? call.tool_name : '';
  const cwd = typeof call.cwd === 'string' && call.cwd ? call.cwd : process.cwd();
  const limit = crossedLimit(tool, call.tool_input, cwd);
  if (limit) return { decision: limit.decision, reason: limitReason(limit) };
  const command = (call.tool_input as { command?: unknown } | undefined)?.command;
  if (work === 'design' && SHELLS.has(tool) && typeof command === 'string')
    if (designDelete(command, cwd)) return { decision: 'allow', reason: '' };
}
