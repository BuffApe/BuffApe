import { commandEnvironment } from './command-environment.ts';
import { redactOutput } from './redacted-stream.ts';
import { normalizeSnapshotRaw, normalizeSnapshotText } from './snapshot-normalize.ts';

export type SnapshotRedact = (text: string) => string;

/** Map wrapped and path-separator spellings back to their entire original spans. */
function compact(text: string) {
  let value = '';
  const positions: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (/\s/u.test(text[i] ?? '')) continue;
    value += text[i] === '\\' ? '/' : text[i];
    positions.push(i);
  }
  return { value, positions };
}

/** Hidden values are replaced wherever they stand, wrapped spellings included, after `normalize`. */
function redactorWith(
  hidden: readonly string[],
  normalize: (text: string) => string,
): SnapshotRedact {
  const values = [
    ...new Set(
      hidden
        .map(normalize)
        .filter((value) => value.trim())
        .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]),
    ),
  ];
  return (input: string) => {
    const text = normalize(input);
    if (!values.length) return text;
    const raw = compact(text);
    const spellings = new Set(values);
    for (const value of values) {
      const needle = compact(value).value;
      if (!needle) continue;
      for (let at = raw.value.indexOf(needle); at !== -1; at = raw.value.indexOf(needle, at + 1)) {
        const start = raw.positions[at];
        const end = raw.positions[at + needle.length - 1];
        if (start !== undefined && end !== undefined) spellings.add(text.slice(start, end + 1));
      }
    }
    return redactOutput(text, [...spellings]).text;
  };
}

/** The text with the JSON escapes `\uXXXX` and `\/` spelled plainly. */
export const decodeEscapes = (text: string): string =>
  text.replace(/\\(?:u([\da-f]{4})|\/)/gi, (_all, hex: string | undefined) =>
    hex ? String.fromCharCode(Number.parseInt(hex, 16)) : '/',
  );

/**
 * Plain-text redaction for text shown as written: the text is one string, never read as JSON, a
 * percent sign is only a character (a setting may hold one), and control characters go. Each value
 * is also hidden as it reads with its escapes decoded, for text decoded before it is redacted.
 */
export const snapshotTextRedactor = (hidden: readonly string[]): SnapshotRedact =>
  redactorWith([...hidden, ...hidden.map(decodeEscapes)], normalizeSnapshotRaw);

/** Whole-string RD1b redaction: include wrapped spellings in the same merged-span pass. */
export function snapshotRedactor(hidden: readonly string[]): SnapshotRedact {
  const whole = redactorWith(hidden, normalizeSnapshotText);
  return (text) => {
    // Decode only transport syntax. Keys and numbers are protocol, not run text.
    try {
      const json: unknown = JSON.parse(text);
      if (json && typeof json === 'object')
        return JSON.stringify(json, (_key, value: unknown) =>
          typeof value === 'string' ? whole(value) : value,
        );
    } catch {
      /* Plain output is one whole string too. */
    }
    return whole(text);
  };
}

/** A failed settings read cannot authorize showing run text. */
export function configuredSnapshotRedact(root: string): SnapshotRedact {
  try {
    return snapshotRedactor(commandEnvironment(root).hidden);
  } catch {
    return () => '[redacted]';
  }
}
