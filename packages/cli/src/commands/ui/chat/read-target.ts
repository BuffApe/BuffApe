import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, posix, sep, win32 } from 'node:path';
import { diagnosticText, pathText } from './detail.ts';

export const pathApi = (folder: string) => (/^[a-z]:[/\\]|^\\\\/i.test(folder) ? win32 : posix);
export const outside = (path: string) =>
  path === '..' || path.startsWith('../') || win32.isAbsolute(path);

export function relativeTarget(folder: string, target: string): string {
  const paths = pathApi(folder);
  return paths.relative(folder, paths.resolve(folder, target)).replaceAll('\\', '/') || '.';
}

export function displayPath(folder: string, target: string): string {
  const relative = relativeTarget(folder, target);
  return pathText(
    outside(relative) ? pathApi(folder).resolve(folder, target).replaceAll('\\', '/') : relative,
  );
}

export function displayTarget(folder: string, verb: string, target: string): string {
  if (['read', 'edit', 'write'].includes(verb)) return displayPath(folder, target);
  if (verb === 'search') {
    // A search expression stays text; absolute paths and explicit relative paths use the path view.
    return win32.isAbsolute(target) || /(?:^|[/\\])\.{1,2}[/\\]/.test(target)
      ? displayPath(folder, target)
      : pathText(target);
  }
  return diagnosticText(target).slice(0, 2000);
}

export async function linkedRead(folder: string, target: string): Promise<boolean | undefined> {
  if (target.startsWith('\\') || target.startsWith('//')) return false;
  return boundedRead(async () => {
    try {
      const core = dirname(dirname(await fs.realpath(join(folder, 'node_modules/@buffcore/cli'))));
      return !outside(relativeTarget(core, pathApi(folder).resolve(folder, target)));
    } catch {
      return false;
    }
  });
}

/** Raw local paths only; segments stay exactly as the agent wrote them. */
function siblingCandidate(folder: string, target: string): boolean {
  const foreign = sep === '\\' ? '/' : '\\';
  if (
    !isAbsolute(target) ||
    target.startsWith('\\') ||
    target.startsWith('//') ||
    target.includes(foreign)
  )
    return false;
  const segments = target.slice(parse(target).root.length).split(sep);
  if (segments.some((part) => !part || /[. ]$/.test(part))) return false;
  const parent = dirname(folder);
  return (
    dirname(parent) !== parse(parent).root &&
    dirname(target) === parent &&
    target !== folder &&
    outside(relativeTarget(target, homedir())) &&
    pathText(target) === target
  );
}

/** Filesystem checks follow the string and parent rules, and never block a turn indefinitely. */
export async function siblingFolder(folder: string, target: string): Promise<string | undefined> {
  if (!siblingCandidate(folder, target)) return;
  return boundedRead(async () => {
    const [entry, real, root, home] = await Promise.all([
      fs.lstat(target),
      fs.realpath(target),
      fs.realpath(folder),
      fs.realpath(homedir()),
    ]);
    return entry.isDirectory() &&
      real === target &&
      dirname(real) === dirname(root) &&
      real !== root &&
      outside(relativeTarget(real, home))
      ? real
      : undefined;
  });
}

async function boundedRead<T>(read: () => Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), 1000);
      }),
    ]);
  } catch {
    return;
  } finally {
    clearTimeout(timer);
  }
}
