import { randomBytes } from 'node:crypto';

/**
 * Old ids are scrubbed as a courtesy. Encoded or split copies may stay in stored chat and takeover
 * text. An old id is never accepted for a later turn: each turn checks only its own id.
 */
export function newLaunchId(): string {
  return `ape-${randomBytes(16).toString('hex')}`;
}

/** Decode before scrubbing; preserve JSON structure, including keys, without encoding a secret. */
export function scrubLaunchIds(text: string): string {
  let changed = false;
  const scrub = (value: string): string => {
    let decoded = value;
    for (;;) {
      const next = decoded.replace(/\\u([a-f0-9]{4})|\\(\\)/gi, (_, hex, slash) =>
        hex ? String.fromCharCode(Number.parseInt(hex, 16)) : slash,
      );
      if (next === decoded) break;
      decoded = next;
    }
    let clean = decoded;
    clean = clean.replace(/turn=(?:ape-)?[a-f0-9]{32}|ape-[a-f0-9]{32}/gi, 'launchid');
    if (clean === decoded) return value;
    changed = true;
    return clean;
  };
  try {
    const value = JSON.parse(text, (_key, value: unknown) => {
      if (typeof value === 'string') return scrub(value);
      if (value && typeof value === 'object' && !Array.isArray(value))
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [scrub(key), item]));
      return value;
    });
    return changed ? JSON.stringify(value) : text;
  } catch {
    return scrub(text);
  }
}
