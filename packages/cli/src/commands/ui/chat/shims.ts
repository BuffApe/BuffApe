import type { ChildProcess } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

const shells = new WeakSet<ChildProcess>();
export function shellChild(child: ChildProcess): ChildProcess {
  shells.add(child);
  return child;
}
export const isShellChild = (child: ChildProcess): boolean => shells.has(child);

/** Resolve only real files inside the installed shim's folder, including through links. */
function localTarget(folder: string, path: string): string | undefined {
  const target = realpathSync.native(resolve(folder, path));
  const part = relative(folder, target);
  return part &&
    !isAbsolute(part) &&
    part !== '..' &&
    !part.startsWith(`..${sep}`) &&
    statSync(target).isFile()
    ? target
    : undefined;
}

/** npm's fixed invocation lines can name a native executable or a script run by sibling Node. */
export function resolveShim(file: string): { file: string; args: string[] } | undefined {
  try {
    const folder = realpathSync.native(dirname(file));
    const line = readFileSync(file, 'utf8').trim().split(/\r?\n/).at(-1)?.trim();
    if (!line) return;
    const prefix = '(?:@?|endLocal & goto #_undefined_# 2>NUL \\|\\| title %COMSPEC% & )';
    const exe = new RegExp(`^${prefix}"%dp0%[\\\\/]?([^"%\\r\\n]+\\.exe)"\\s+%\\*$`, 'i').exec(
      line,
    );
    if (exe) {
      const target = localTarget(folder, exe[1] as string);
      return target ? { file: target, args: [] } : undefined;
    }
    const script = new RegExp(
      `^${prefix}"%_prog%"\\s+"%dp0%[\\\\/]?([^"%\\r\\n]+\\.[cm]?js)"\\s+%\\*$`,
      'i',
    ).exec(line);
    if (!script) return;
    const target = localTarget(folder, script[1] as string);
    const node = localTarget(folder, 'node.exe');
    return target && node ? { file: node, args: [target] } : undefined;
  } catch {
    /* An unfamiliar or missing target keeps the existing shell launch. */
  }
}
