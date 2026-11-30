import { sensitiveFieldNames } from '@buffcore/db';

/** Keys that always hold secrets: by substring, and short ones by exact name. */
const ALWAYS = ['password', 'secret', 'token', 'authorization', 'cookie', 'apikey', 'api_key'];
const EXACT = new Set(['pin', 'otp', 'code', 'invitecode', 'pairingcode']);

/** Values that look like secrets or contact details, wherever they appear in text. */
const PATTERNS: [RegExp, string][] = [
  [/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/g, '[email]'],
  [/\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{12,}\b/g, '[key]'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [token]'],
  // Only after the header's name: the word "Basic" alone is ordinary prose.
  [/\b(Authorization["']?\s*:\s*["']?Basic)\s+[A-Za-z0-9+/]{8,}=*/gi, '$1 [token]'],
  [/\b((?:Set-)?Cookie["']?\s*:\s*["']?)[^\r\n"']+/gi, '$1[redacted]'],
  [/\b(?:AIza[0-9A-Za-z_-]{35}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/g, '[key]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[key]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[jwt]'],
  [/\+?\b\d[\d\s().-]{8,}\d\b/g, '[number]'],
];

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/** Scrub free text. Record IDs (UUIDs) stay: they identify rows, not people, and help debugging. */
export function redactText(input: string): string {
  // A database error carries Postgres's detail, which can quote a whole row (a child's words, an
  // address): keep the error, drop the detail.
  const text = input.replace(DB_DETAIL, '\n - detail: [redacted]');
  const scrub = (part: string) =>
    PATTERNS.reduce((out, [re, replacement]) => out.replace(re, replacement), part);
  let out = '';
  let last = 0;
  for (const match of text.matchAll(UUID)) {
    out += scrub(text.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  return out + scrub(text.slice(last));
}

/** Postgres's detail lines as MikroORM appends them to an error message. */
const DB_DETAIL = /\n - detail: [\s\S]*?(?=\n\s+at |$)/g;

const isSensitiveKey = (key: string, marked: Set<string>) => {
  const lower = key.toLowerCase();
  return marked.has(key) || EXACT.has(lower) || ALWAYS.some((word) => lower.includes(word));
};

/**
 * Scrub before anything leaves for logs or error reports: marked fields and secret-sounding
 * keys are replaced, and text is cleaned of emails, keys, tokens and phone numbers.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[deep]';
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    const marked = sensitiveFieldNames();
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        isSensitiveKey(k, marked) ? '[redacted]' : redact(v, depth + 1),
      ]),
    );
  }
  return value;
}
