// A block's settings checked in the editor against the JSON Schema `get_editor` sends, the same
// one the settings forms are drawn from, so a pasted block that wouldn't save is left out at once.
// A block whose settings the server couldn't write as JSON Schema is never taken from a paste.
// Pasted settings arrive as text: past 64 KB or 32 levels deep they are refused before parsing.
import type { BlockDefinition } from '@buffcore/contracts/content';
import { z } from 'zod';

type Settings = BlockDefinition['settings'];

/** The most a pasted block's settings may be, as text. */
export const SETTINGS_MAX_BYTES = 64 * 1024;
/** The deepest pasted settings may nest: objects and arrays, the settings object counting as one. */
export const SETTINGS_MAX_DEPTH = 32;

/** The settings check for a block's JSON Schema; one that refuses everything without a schema. */
export function settingsOf(schema: Record<string, unknown> | null): Settings {
  if (!schema) return z.never() as unknown as Settings;
  try {
    return z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]) as Settings;
  } catch {
    return z.never() as unknown as Settings;
  }
}

/** Whether JSON text is small and shallow enough to parse: counted, never parsed. */
export function withinLimits(text: string): boolean {
  if (new TextEncoder().encode(text).length > SETTINGS_MAX_BYTES) return false;
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '\\') i++;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '{' || ch === '[') {
      if (++depth > SETTINGS_MAX_DEPTH) return false;
    } else if (ch === '}' || ch === ']') depth--;
  }
  return true;
}
