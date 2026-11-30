// The list's paths (gitignore patterns from the repository's root, `agents.ts` in @buffcore/config)
// as each reader writes them: a matcher for ape's own checks, and each agent's own syntax.

/** A pattern in its parts: `!` keeps a path readable, a `/` anchors it, `dir/` is a folder. */
function parts(pattern: string) {
  const keep = pattern.startsWith('!');
  const body = (keep ? pattern.slice(1) : pattern).replace(/\/$/, '');
  return {
    keep,
    folder: (keep ? pattern.slice(1) : pattern).endsWith('/'),
    anchored: body.includes('/'),
    path: body.replace(/^\//, ''),
  };
}

const GLOB: Record<string, string> = { '**/': '(?:.*/)?', '/**': '/.*', '**': '.*', '*': '[^/]*' };

/** Whether a path from the repository's root (with `/`) matches, as git would: a folder's files too. */
export function matches(pattern: string, path: string): boolean {
  const { anchored, path: body } = parts(pattern);
  const source = body
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\/|\/\*\*$|\*\*|\*|\?/g, (token) => GLOB[token] ?? '[^/]');
  return new RegExp(`^${anchored ? '' : '(?:.*/)?'}${source}(?:/.*)?$`).test(path);
}

/** Whether the list hides a path: the last pattern that matches decides, as in .gitignore. */
export function isHidden(hidden: readonly string[], path: string): boolean {
  return hidden.reduce((hide, p) => (matches(p, path) ? !parts(p).keep : hide), false);
}

/** Claude Code's deny rule: gitignore patterns, `/` from the project's folder, `!` an exception. */
export function claudeRule(pattern: string): string {
  const { keep, folder, anchored, path } = parts(pattern);
  return `Read(${keep ? '!' : ''}${anchored ? '/' : ''}${path}${folder ? '/**' : ''})`;
}

/**
 * Codex's glob under its workspace root, or null for an exception: Codex has none, so it hides
 * what the exception keeps too.
 */
export function codexGlob(pattern: string): string | null {
  const { keep, folder, anchored, path } = parts(pattern);
  if (keep) return null;
  return `${anchored ? '' : '**/'}${path}${folder ? '/**' : ''}`;
}

/**
 * OpenCode's wildcard, whose `*` crosses folders: a leading `*` matches the path however OpenCode
 * gives it (from the project or from the disk's root). It may hide a little more, never less.
 */
export function openCodeWildcard(pattern: string): string {
  const { folder, path } = parts(pattern);
  return `*${path}${folder ? '/*' : ''}`;
}

/** Whether the pattern keeps a path readable (`!`). */
export const keeps = (pattern: string) => parts(pattern).keep;
