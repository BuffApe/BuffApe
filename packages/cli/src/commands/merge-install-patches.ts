/**
 * The paths a patch line names, read as pnpm's patch parser reads them: after `--- ` or `+++ ` it
 * skips six characters whatever they are (`--- a/`), and `diff --git` must spell `a/… b/…`.
 * `null` is a header pnpm could not read; `undefined`, a line that names no file.
 */
function pathsOf(line: string): string[] | null | undefined {
  if (line.startsWith('--- ') || line.startsWith('+++ ')) return [line.slice(6)];
  if (line.startsWith('diff --git ')) {
    const both = /^diff --git a\/(.*?) b\/(.*?)\s*$/.exec(line);
    return both ? [both[1] ?? '', both[2] ?? ''] : null;
  }
  const named = /^(?:rename from |rename to |copy from |copy to |Index: )(.*)$/.exec(line);
  return named ? [named[1] ?? ''] : undefined;
}

/**
 * A path that stays below the package it patches: not empty, no absolute, home or UNC start, no
 * drive or stream (`:`), backslash, quote or control character, and no segment ending in a dot or
 * a space (`..`, and what Windows trims to it).
 */
const plainPath = (path: string) =>
  path !== '' &&
  !/^[/~]/.test(path) &&
  !/["\\:\p{Cc}]/u.test(path) &&
  path.split('/').every((part) => !/[. ]$/.test(part));

/**
 * Whether every file a patch names stays below the package it patches. pnpm applies a patch's
 * paths as written, scripts off or not. A line's carriage return is not part of its path here, so
 * a path pnpm would read with one is judged without it, which is stricter.
 */
export const patchSafe = (text: string) =>
  text.split('\n').every((line) => {
    const paths = pathsOf(line.replace(/\r$/, ''));
    return paths === undefined || paths?.every(plainPath) === true;
  });

/** The patch files a `patchedDependencies` map names: a path, or a lockfile's `{ hash, path }`. */
export const patchFiles = (value: unknown): unknown[] =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.values(value).map((file) =>
        file && typeof file === 'object' ? (file as { path?: unknown }).path : file,
      )
    : [];
