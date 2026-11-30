import { readFileSync } from 'node:fs';
import { join, posix, win32 } from 'node:path';
import { stackFrame } from './snapshot-tokens.ts';

const internal = /(?:^|[/\\])(?:node_modules|\.pnpm)(?:[/\\]|$)/i;

/** Resolve using the path's own platform, including Windows paths on a Linux host. */
export function productPath(root: string, input: string): string | undefined {
  let path = input.trim();
  if (/^\[redacted\](?:[/\\]|$)/u.test(path)) return;
  if (/^file:/i.test(path)) {
    try {
      const url = new URL(path);
      path = decodeURIComponent(url.pathname);
      if (url.hostname) path = `//${url.hostname}${path}`;
      else path = path.replace(/^\/([a-z]:\/)/i, '$1');
    } catch {
      return;
    }
  }
  path = path.replaceAll('\\', '/');
  root = root.replaceAll('\\', '/');
  if (/^[$~]|^[a-z]:$/iu.test(path)) return;
  if (internal.test(path) || /[\p{C}\p{Zl}\p{Zp}]/u.test(path)) return;
  const api = /^[a-z]:|^\/\//i.test(path) || /^[a-z]:|^\/\//i.test(root) ? win32 : posix;
  const relative = api.relative(root, api.resolve(root, path)).replaceAll('\\', '/');
  const safe =
    relative === '..' || relative.startsWith('../') || api.isAbsolute(relative)
      ? api.basename(path)
      : relative;
  if (
    !safe ||
    safe === '.' ||
    safe === '..' ||
    /[:\\]|^\/|[$]|(?:^|\/)~|\uFFFD/u.test(safe) ||
    internal.test(safe)
  )
    return;
  return safe;
}

export function location(
  root: string,
  problem: Record<string, unknown>,
  sources: Map<string, string[]>,
) {
  if (
    typeof problem.path === 'string' &&
    Number.isSafeInteger(problem.line) &&
    Number(problem.line) > 0
  )
    return {
      path: problem.path,
      line: Number(problem.line),
      message: problem.message ?? problem.detail,
    };
  if (typeof problem.detail !== 'string') return;
  const first = problem.detail.split('\n')[0] ?? '';
  const scene = /^(No scene .+) in prototype\/scenes\.ts(?:\..*)?$/.exec(first);
  if (scene) return { path: 'prototype/scenes.ts', line: 1, message: scene[1] };
  const located = stackFrame(first)
    ? null
    : /^(.+?):([1-9]\d*)(?::\d+)?(?:\s{2,}|:\s*|\s+)(.+)$/.exec(first);
  if (located)
    return {
      path: located[1] as string,
      line: Number(located[2]),
      message: `${located[3]}${problem.detail.slice(first.length)}`,
    };
  // Rendered checks have no source map: point at the scene declaration or theme file.
  const path = problem.check === 'theme' ? 'design/theme.ts' : 'prototype/scenes.ts';
  let line = 1;
  if (typeof problem.scene === 'string') {
    try {
      const rows = sources.get(path) ?? readFileSync(join(root, path), 'utf8').split('\n');
      sources.set(path, rows);
      const at = rows.findIndex(
        (row) => row.includes(`'${problem.scene}'`) || row.includes(`"${problem.scene}"`),
      );
      if (at >= 0) line = at + 1;
    } catch {
      sources.set(path, []);
    }
  } else if (problem.check !== 'theme') return;
  return { path, line, message: problem.detail };
}
