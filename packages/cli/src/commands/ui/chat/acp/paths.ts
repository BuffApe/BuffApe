/**
 * The paths a tool call names, as absolute paths, for the studio's call (`calls.ts`). Nothing here
 * decides anything: the one path check is `check.ts`, run over every value by `hidden.ts`.
 * Plain Node only.
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The input fields that carry a path, beside `paths` (a list) and the call's locations. */
const PATH_FIELDS = [
  'path',
  'file_path',
  'filePath',
  'abs_path',
  'old_path',
  'new_path',
  'source',
  'destination',
];

export interface PathContext {
  cwd: string;
  root: string;
  hidden: readonly string[];
  /** Tests only: the system whose rules apply (case). */
  platform?: NodeJS.Platform;
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Every path-like value in one tool input. */
export function inputPaths(rawInput: unknown): unknown[] {
  const input = record(rawInput);
  const paths: unknown[] = [];
  for (const field of PATH_FIELDS) if (field in input) paths.push(input[field]);
  if ('paths' in input)
    if (Array.isArray(input.paths)) paths.push(...input.paths);
    else paths.push(input.paths);
  return paths;
}

/** A path as the agent gave it, as an absolute path; null when it can't be read as one. */
export function absolutePath(path: unknown, cwd: string): string | null {
  if (typeof path !== 'string' || !path || path.includes('\0')) return null;
  let plain = path;
  if (/^file:/i.test(path))
    try {
      plain = fileURLToPath(path, { windows: process.platform === 'win32' });
    } catch {
      return null;
    }
  return resolve(cwd, plain);
}
