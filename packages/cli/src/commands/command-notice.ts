import type { Command } from 'commander';
import { findRoot } from '../project.ts';
import type { CheckOptions } from './update-check.ts';
import { dueNotice, markShown } from './update-notice.ts';

/** Commands with their own notice (`dev`, `upgrade`) or whose output is a protocol (`mcp`). */
const OWN = ['dev', 'mcp', 'upgrade'];

/** The product folder the command runs in, or null outside one. */
function productRoot(): string | null {
  try {
    return findRoot();
  } catch {
    return null;
  }
}

/** The top-level command an action belongs to (`ape change merge` is `change`). */
function topName(action: Command, program: Command): string {
  let command = action;
  while (command.parent && command.parent !== program) command = command.parent;
  return command.name();
}

/**
 * Until restored, the first JSON object a command prints with `console.log` carries
 * `updateNotice`; any other output passes unchanged. Calls `added` when it did.
 */
function intoJson(line: string, added: () => void): () => void {
  const original = console.log;
  let done = false;
  console.log = (...args: unknown[]) => {
    const [text] = args;
    if (!done && args.length === 1 && typeof text === 'string' && text.trimStart().startsWith('{'))
      try {
        const value = JSON.parse(text);
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          done = true;
          added();
          const indent = text.includes('\n') ? 2 : undefined;
          return original(JSON.stringify({ ...value, updateNotice: line }, null, indent));
        }
      } catch {
        // Not JSON: printed as it is.
      }
    original(...args);
  };
  return () => {
    console.log = original;
  };
}

/**
 * The one-line notice of a newer BuffCore, for every command run in a product, at most once a
 * day per product: after the command, on stderr (stdout stays the command's own), or as
 * `updateNotice` in its `--json` object. It reads only the last check's cache, so no command
 * waits on the registry; `ape dev`, `ape mcp` and `ape upgrade --check` refresh it.
 */
export function addUpdateNotice(
  program: Command,
  root: () => string | null = productRoot,
  options: CheckOptions = {},
): void {
  let pending: { folder: string; line: string } | null = null;
  let restore: (() => void) | null = null;
  program.hook('preAction', async (_program, action) => {
    pending = null;
    if (OWN.includes(topName(action, program))) return;
    const folder = root();
    const line = folder
      ? await dueNotice(folder, { ...options, cacheOnly: true }).catch(() => null)
      : null;
    if (!folder || !line) return;
    if (action.opts().json) restore = intoJson(line, () => markShown(folder, options));
    else pending = { folder, line };
  });
  program.hook('postAction', () => {
    restore?.();
    restore = null;
    if (!pending) return;
    console.error(pending.line);
    markShown(pending.folder, options);
    pending = null;
  });
}
