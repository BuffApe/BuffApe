import { stripVTControlCharacters } from 'node:util';
import type { AgentId } from '@buffcore/contracts/workbench';
import { diagnosticText } from './detail.ts';
import { failure, jsonLine, object, t } from './prompt.ts';

function allowedRate(event: Record<string, unknown>): boolean {
  return [event.status, object(event.rate_limit_info).status].some(
    (status) => status === 'allowed' || status === 'allowed_warning',
  );
}

function jsonError(line: string): string | null {
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value === 'string') return value;
    const event = object(value);
    if (allowedRate(event)) return '';
    const error = object(event.error);
    const message = error.message ?? event.message ?? event.errors ?? event.result ?? event.error;
    if (typeof message === 'string') return message;
    return Array.isArray(message)
      ? message.filter((part) => typeof part === 'string').join('\n')
      : '';
  } catch {
    return null;
  }
}

/** Only a parsed JSON message is suitable for an unknown error's visible sentence. */
export function firstErrorLine(raw: string): string {
  for (const line of stripVTControlCharacters(raw).split(/\r?\n/)) {
    const parsed = jsonError(line.trim());
    const first = parsed
      ?.split(/\r?\n/)
      .find((part) => part.trim())
      ?.trim();
    if (first && !/[{[]\s*(?:["{[}\]]|-?\d|true\b|false\b|null\b)/.test(first))
      return diagnosticText(first).slice(0, 500);
  }
  return '';
}

function resetDate(value: unknown): Date | null {
  const numeric =
    typeof value === 'number' || (typeof value === 'string' && /^\d{10,13}$/.test(value));
  const stamp = numeric
    ? Number(value) * (Number(value) < 1e12 ? 1000 : 1)
    : typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/i.test(value)
      ? Date.parse(value)
      : NaN;
  return Number.isFinite(stamp) && stamp > 0 && !Number.isNaN(new Date(stamp).getTime())
    ? new Date(stamp)
    : null;
}

/** CLI versions use both snake_case and camelCase reset fields. Never display an unparsed value. */
function structuredReset(value: unknown, depth = 0): Date | null {
  if (depth > 4) return null;
  const fields = object(value);
  if (allowedRate(fields)) return null;
  for (const [key, entry] of Object.entries(fields)) {
    if (/^(?:resets?_?at|reset_?time|reset_?timestamp)$/i.test(key)) {
      const date = resetDate(entry);
      if (date) return date;
    }
  }
  for (const entry of Object.values(fields)) {
    const date = structuredReset(entry, depth + 1);
    if (date) return date;
  }
  return null;
}

/** Only rejection events and explicit error codes need the JSON envelope to prove a rate limit. */
function rateFailure(raw: string): boolean {
  return stripVTControlCharacters(raw)
    .split(/\r?\n/)
    .some((line) => {
      const event = jsonLine(line);
      if (allowedRate(event)) return false;
      const info = object(event.rate_limit_info);
      if (
        event.type === 'rate_limit_event' &&
        (info.status === 'rejected' || event.status === 'rejected')
      )
        return true;
      const error = object(event.error);
      const code = error.code ?? error.type ?? event.code ?? event.type;
      return (
        typeof code === 'string' &&
        /^(?:rate_limit_(?:error|exceeded)|too_many_requests|429)$/.test(code)
      );
    });
}

/** Interpret a CLI clock in its named zone, then let Intl show it in this machine's zone. */
function clockDate(hour: number, minute: number, zone?: string): Date {
  const now = new Date();
  if (!zone) {
    const date = new Date(now);
    date.setHours(hour, minute, 0, 0);
    if (date <= now) date.setDate(date.getDate() + 1);
    return date;
  }
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = (date: Date) =>
    Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, Number(p.value)]));
  const day = parts(now);
  let wall = Date.UTC(day.year ?? 0, (day.month ?? 1) - 1, day.day, hour, minute);
  let date = new Date(wall);
  for (let attempt = 0; attempt < 3; attempt++) {
    const p = parts(date);
    const shown = Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day, p.hour, p.minute, p.second);
    date = new Date(date.getTime() + wall - shown);
    if (attempt === 1 && date <= now) wall += 24 * 60 * 60_000;
  }
  return date;
}

function textReset(text: string): Date | null {
  const iso = /\bresets?(?:\s+(?:at|after|on))?\s+(\d{4}-\d\d-\d\dT\S+)/i.exec(text);
  if (iso) return resetDate(iso[1]?.replace(/[.,;]+$/, ''));
  const clock =
    /\bresets?(?:\s+(?:at|after))?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*\(([^)\r\n]+)\))?/i.exec(
      text,
    );
  if (!clock || (!clock[2] && !clock[3])) return null;
  let hour = Number(clock[1]);
  const minute = Number(clock[2] ?? 0);
  if (minute > 59 || hour > (clock[3] ? 12 : 23) || (clock[3] && hour < 1)) return null;
  if (clock[3]) hour = (hour % 12) + (clock[3].toLowerCase() === 'pm' ? 12 : 0);
  try {
    return clockDate(hour, minute, clock[4]);
  } catch {
    return null;
  }
}

function rateSentence(name: string, raw: string, text: string): string {
  let date: Date | null = null;
  for (const line of stripVTControlCharacters(raw).split(/\r?\n/)) {
    try {
      date = structuredReset(JSON.parse(line));
      if (date) break;
    } catch {
      /* Plain CLI text is handled after structured fields. */
    }
  }
  date ??= textReset(text);
  if (!date) return t('chat.rateLimited', { agent: name });
  const locale = /^es(?:[-_.]|$)/i.test(
    process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '',
  )
    ? 'es'
    : 'en';
  const when = new Intl.DateTimeFormat(locale, {
    ...(date.toDateString() === new Date().toDateString() ? {} : { dateStyle: 'medium' }),
    timeStyle: 'short',
  }).format(date);
  return t('chat.rateLimitedUntil', { agent: name, when });
}

export function failureSentence(agent: AgentId, raw: string, signedOut = false): string {
  const text = stripVTControlCharacters(raw)
    .split(/\r?\n/)
    .map((line) => jsonError(line) ?? line)
    .join('\n');
  const names: Partial<Record<AgentId, string>> = {
    claude: 'Claude Code',
    codex: 'Codex',
    opencode: 'OpenCode',
  };
  const name = names[agent] ?? agent;
  if (
    /windows unelevated restricted-token sandbox|cannot enforce deny-read restrictions directly/i.test(
      text,
    )
  )
    return t('chat.windowsSandbox');
  if (
    agent === 'codex' &&
    /\bbwrap:[^\r\n]*(?:Operation not permitted|Permission denied)/i.test(text)
  )
    return t('chat.linuxSandbox');
  if (
    /model/i.test(text) &&
    /not (?:supported|allowed|available)|does not (?:support|exist)|(?:not have|no) access|access.*denied/i.test(
      text,
    )
  ) {
    const model = /['"`]([^'"`\s]+)['"`]\s+model|model\s+['"`]([^'"`\s]+)['"`]/i.exec(text);
    return model
      ? t('chat.modelDenied', { agent: name, model: diagnosticText(model[1] ?? model[2] ?? '') })
      : t('chat.requestedModelDenied', { agent: name });
  }
  const error = failure(text);
  if (signedOut || (error.kind === 'error' && error.signedOut))
    return t('chat.signedOut', { agent: name });
  if (
    /rate[ _-]*limit|too many requests|\b429\b|usage limit|hit your limit/i.test(text) ||
    rateFailure(raw)
  )
    return rateSentence(name, raw, text);
  const line = firstErrorLine(raw);
  return line ? t('chat.stoppedError', { error: line }) : t('chat.stoppedDetails');
}
