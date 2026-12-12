/**
 * The ACP bridge's lines (`acp/lines.ts`) as the studio's chat events. A failure becomes a
 * sentence from the catalog in the person's language; a notice is the adapter's system line
 * (`acpNotice`). Malformed lines give nothing.
 */
import type { ChatEvent } from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { type AcpCode, isAcpCode } from './acp/lines.ts';
import { en } from './acp.en.ts';
import { es } from './acp.es.ts';

const words = createI18n({ catalogs: [{ en, es }] });

function locale() {
  return matchLocale(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0] as string,
    words.locales,
  );
}

/** The sentence for a code, in the studio's language (LANG). */
export function acpText(code: AcpCode): string {
  return words.t(locale(), `acp.${code}`);
}

/** One of the studio's ACP lines (`acp.line.*`), in the studio's language. */
export function acpWords(key: `acp.line.${string}`, values?: Record<string, unknown>): string {
  return words.t(locale(), key, values as never);
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function read(line: string): Record<string, unknown> | null {
  try {
    return record(JSON.parse(line));
  } catch {
    return null;
  }
}

const VERBS = ['read', 'edit', 'write', 'search', 'ran', 'fetch', 'other'] as const;
type Verb = (typeof VERBS)[number];

function toolEvent(value: unknown): ChatEvent[] {
  const tool = record(value);
  if (!tool || typeof tool.id !== 'string' || typeof tool.name !== 'string') return [];
  const verb: Verb = VERBS.find((known) => known === tool.verb) ?? 'other';
  const targets = Array.isArray(tool.targets)
    ? tool.targets.filter((target): target is string => typeof target === 'string')
    : [];
  return [
    {
      kind: 'tool',
      id: tool.id,
      name: tool.name,
      verb,
      targets,
      ...(targets[0] ? { target: targets[0] } : {}),
    },
  ];
}

/** A plan's counts as the chat's steps, when they are whole numbers that make sense. */
function stepsEvent(steps: Record<string, unknown>): ChatEvent[] {
  const { done, total } = steps;
  if (!Number.isSafeInteger(done) || !Number.isSafeInteger(total)) return [];
  const [finished, all] = [done as number, total as number];
  return all > 0 && finished >= 0 && finished <= all
    ? [{ kind: 'steps', done: finished, total: all }]
    : [];
}

/** One bridge line's chat events. */
export function parseAcpLine(line: string): ChatEvent[] {
  const value = read(line);
  if (!value) return [];
  if (typeof value.text === 'string') return value.text ? [{ kind: 'text', text: value.text }] : [];
  if ('tool' in value) return toolEvent(value.tool);
  if (typeof value.file === 'string') return [{ kind: 'file', path: value.file }];
  const steps = record(value.steps);
  if (steps) return stepsEvent(steps);
  if (typeof value.refused === 'string') return [{ kind: 'refused', id: value.refused }];
  if (isAcpCode(value.fail))
    return [
      {
        kind: 'error',
        message: acpText(value.fail),
        ...(value.fail === 'signedOut' ? { signedOut: true } : {}),
      },
    ];
  const done = record(value.done);
  if (done)
    return [
      { kind: 'done', ...(typeof done.session === 'string' ? { session: done.session } : {}) },
    ];
  return [];
}

/** A notice line's sentence, for the adapter's system line; nothing for any other line. */
export function acpNotice(line: string): string | undefined {
  const value = read(line);
  return value && isAcpCode(value.notice) ? acpText(value.notice) : undefined;
}
