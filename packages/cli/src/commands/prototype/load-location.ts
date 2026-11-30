import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Surface } from '@buffcore/config';
import { surfaceDir } from './export.ts';

export interface LoadContext {
  root?: string | undefined;
  urls?: Partial<Record<Surface, string>> | undefined;
}

/** Only the run's configured loopback surfaces may be read again. */
export function ownSurface(context: LoadContext, input: string): Surface | undefined {
  try {
    const url = new URL(input);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
      return;
    return (['admin', 'app'] as const).find((surface) => {
      const address = context.urls?.[surface];
      return address && new URL(address).origin === url.origin;
    });
  } catch {
    return;
  }
}

export function devRoot(context: LoadContext, input: string): string | undefined {
  const root = context.root;
  if (!ownSurface(context, input) || !root) return;
  const origin = new URL(input).origin;
  const roots = new Set(
    (['admin', 'app'] as const).flatMap((surface) => {
      const address = context.urls?.[surface];
      return address && new URL(address).origin === origin
        ? [surfaceDir(root, surface) ?? root]
        : [];
    }),
  );
  return roots.size === 1 ? [...roots][0] : undefined;
}

/** Expo prints frames relative to the enclosing workspace, including for a nested product. */
export function workspaceRoot(root: string): string {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    if (dirname(dir) === dir) return root;
  }
}

export const withoutQuery = (input: string) => input.split(/[?#]/)[0] ?? input;

/** Map a request only against its own server root. Unknown URLs disclose their origin alone. */
export function loadLocation(root: string, input: string, context: LoadContext): string {
  if (!/^https?:/i.test(input)) return withoutQuery(input);
  try {
    const url = new URL(input);
    const base = devRoot(context, input);
    if (!base) return url.origin;
    const pathname = decodeURIComponent(url.pathname);
    const file = pathname.startsWith('/@fs/')
      ? pathname.slice(5).replace(/^\/([a-z]:\/)/i, '$1')
      : resolve(base, `.${pathname}`);
    const path = relative(root, file);
    if (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`) && existsSync(file))
      return path.replaceAll('\\', '/');
    return url.origin;
  } catch {
    return '';
  }
}
