/**
 * The turn's record, kept as JSONL beside the chat: every ACP message both ways
 * (`{ at, dir, message }`), every permission decision, the bridge's `config`, `usage` and end
 * lines, and at the end the last of the agent's stderr without its known noise. Every `_meta`
 * field is removed; the accounts in sign-in answers become `[account]`; email-shaped text becomes
 * `[email]` on every line, the stderr tail included; the values of the agent's keys and fixed
 * variables (8 characters or more) become `[key]` everywhere; the environment and the spawn
 * options are never written. Raw traffic stops at 5 MB with one line saying so; every other line
 * goes through one budget (`budget.ts`): decisions, config lines, errors (the stderr tail) and
 * notes each have their own share of lines (2,000, 100, 100, 100), so none crowds out another,
 * under one byte cap of about 6.1 MB; the rest are counted. Only the latest usage line is kept,
 * and the latest config line is written again at the end even past its share, both before the end
 * line. The record ends with one `closed` line: each kind's kept and dropped lines, and how many
 * usage lines came. These end lines are written outside the budget, so every agent value on them
 * has a fixed size: the session id is a plain token of at most 256 characters (`session.ts`),
 * each name on the config line is cut to 200 characters (the shown unknown mode to 64), usage is
 * numbers; and an end line past 8 KiB all the same is written as an `oversize` note. So a record
 * never passes `RECORD_BOUND`, about 11.4 MB, whatever the agent sends.
 *
 * The limit: a key the agent splits across two messages (two `agent_message_chunk`s) is not
 * found, since each line is redacted on its own. Records stay in the per-user folder outside the
 * worktree and are never committed. Plain Node only.
 */
import { appendFileSync } from 'node:fs';
import { type BudgetKind, BYTE_CAP, createBudget } from './budget.ts';
import type { AcpConfig, BridgeLine } from './lines.ts';
import type { Decision } from './permission.ts';

const CAP = 5 * 1024 * 1024;
/** The most one end line takes: the latest config, the latest usage, `done` or `fail`, `closed`. */
const END_LINE = 8 * 1024;
const END_LINES = 4;
/** The most a record takes: the traffic cap, the budget's byte cap, and the end's four lines. */
export const RECORD_BOUND = CAP + BYTE_CAP + END_LINES * END_LINE;
const STDERR = 2000;
/** The requests whose answers name accounts. */
const SIGN_IN = ['auth/status', 'authenticate'];
const ACCOUNT_FIELD = /email|name|label|description|organi[sz]ation|account|login|user/i;

/** A sign-in answer with every account-like field's value replaced. */
export function withoutAccounts(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutAccounts);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      ACCOUNT_FIELD.test(key) && (typeof item === 'string' || item === null)
        ? '[account]'
        : withoutAccounts(item),
    ]),
  );
}

/** Email-shaped text in any script, with bounded parts so a long line costs linear time. */
const EMAIL =
  /[\p{L}\p{N}\p{M}._%+-]{1,64}@[\p{L}\p{N}\p{M}-]{1,63}(?:\.[\p{L}\p{N}\p{M}-]{1,63}){0,8}\.[\p{L}\p{M}]{2,24}/giu;

/** Text with every email-shaped part replaced. */
export const withoutEmails = (text: string): string =>
  text.includes('@') ? text.replace(EMAIL, '[email]') : text;

/** Text with every secret value (8 characters or more) replaced, in plain and JSON forms. */
export function withoutSecrets(text: string, secrets: readonly string[]): string {
  let kept = text;
  const values = [...new Set(secrets.filter((value) => value.length >= 8))].sort(
    (a, b) => b.length - a.length,
  );
  for (const value of values) {
    kept = kept.replaceAll(value, '[key]');
    kept = kept.replaceAll(JSON.stringify(value).slice(1, -1), '[key]');
  }
  return kept;
}

/** A value without any `_meta` field, at any depth. */
export function withoutMeta(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutMeta);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== '_meta')
      .map(([key, item]) => [key, withoutMeta(item)]),
  );
}

/** The end of stderr worth keeping: noise lines out, then the last 2,000 characters. */
export function stderrTail(text: string, noise: readonly RegExp[] = []): string {
  const kept = text
    .replaceAll('\r', '')
    .split('\n')
    .filter((line) => !noise.some((pattern) => pattern.test(line)))
    .join('\n')
    .trim();
  return kept.slice(-STDERR);
}

export interface Recorder {
  message(dir: 'in' | 'out', message: unknown): void;
  decision(decision: Decision): void;
  /** A `config`, `usage`, `done` or `fail` line the bridge wrote. */
  line(line: BridgeLine): void;
  stderr(text: string, noise?: readonly RegExp[]): void;
}

const short = (value: string | undefined, size = 200) => value?.slice(0, size);
const name = (value: string | null) => (value === null ? null : (short(value) as string));
/** A config line as kept: every agent-given name cut short. */
const keptConfig = (config: AcpConfig): AcpConfig => ({
  ...config,
  mode: name(config.mode),
  model: name(config.model),
  effort: name(config.effort),
  ...(config.unknownMode === undefined ? {} : { unknownMode: short(config.unknownMode, 64) }),
});
/** An end line as kept: the session id cut to 256 characters too. */
const keptEnd = (line: BridgeLine): Record<string, unknown> =>
  'done' in line ? { done: { session: short(String(line.done.session), 256) } } : { ...line };

export function createRecorder(
  path: string | null,
  secrets: readonly string[] = [],
  now = () => new Date().toISOString(),
): Recorder {
  let traffic = 0;
  let capped = false;
  let usages = 0;
  let usage: Record<string, unknown> | null = null;
  let config: Record<string, unknown> | null = null;
  let failed = path === null;
  const budget = createBudget();
  /** The ids of sign-in requests sent, whose answers name accounts. */
  const signIns = new Set<unknown>();
  /** One line as written: redacted, with its newline. */
  const textOf = (entry: Record<string, unknown>) =>
    `${withoutEmails(withoutSecrets(JSON.stringify({ at: now(), ...entry }), secrets))}\n`;
  const append = (text: string) => {
    if (failed || !path) return;
    try {
      appendFileSync(path, text);
    } catch {
      // A record that can't be written never stops the turn.
      failed = true;
    }
  };
  /** One line through the budget, or one of the end's lines (`end`), at most `END_LINE` each. */
  const write = (entry: Record<string, unknown>, kind: BudgetKind | 'end') => {
    const text = textOf(entry);
    const bytes = Buffer.byteLength(text);
    const take =
      kind !== 'end' ? budget.take(kind, bytes) : bytes > END_LINE ? 'oversize' : 'write';
    if (take !== 'drop') append(take === 'oversize' ? textOf({ oversize: kind }) : text);
  };
  /** The end line, after the latest config and usage lines, then the counts. */
  const end = (line: BridgeLine) => {
    for (const latest of [config, usage]) if (latest) write(latest, 'end');
    usage = null;
    write(keptEnd(line), 'end');
    write({ closed: { ...budget.counts(), usage: usages } }, 'end');
  };
  return {
    message: (dir, message) => {
      const value = message as { id?: unknown; method?: unknown; result?: unknown };
      if (dir === 'out' && typeof value?.method === 'string' && SIGN_IN.includes(value.method))
        signIns.add(value.id);
      let shown = withoutMeta(message);
      if (dir === 'in' && value?.method === undefined && signIns.has(value?.id))
        shown = withoutAccounts(shown);
      if (capped || failed || !path) return;
      const text = textOf({ dir, message: shown });
      const bytes = Buffer.byteLength(text);
      if (traffic + bytes > CAP) {
        capped = true;
        write({ capped: true }, 'notes');
        return;
      }
      traffic += bytes;
      append(text);
    },
    decision: (decision) =>
      write(
        {
          decision: {
            ...decision,
            id: short(decision.id),
            ...(decision.tool ? { tool: short(decision.tool) } : {}),
          },
        },
        'decisions',
      ),
    line: (line) => {
      if ('usage' in line) {
        usages += 1;
        usage = { ...line };
      } else if ('done' in line || 'fail' in line) end(line);
      else if ('config' in line) {
        config = { config: keptConfig(line.config) };
        write(config, 'config');
      } else write({ ...line }, 'notes');
    },
    stderr: (text, noise) => {
      const tail = stderrTail(withoutEmails(withoutSecrets(text, secrets)), noise);
      if (tail) write({ stderr: tail }, 'errors');
    },
  };
}
