import { existsSync } from 'node:fs';
import { isAbsolute, resolve, win32 } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import {
  devRoot,
  type LoadContext,
  ownSurface,
  withoutQuery,
  workspaceRoot,
} from './load-location.ts';
import type { LoadFailure } from './scene-errors.ts';

export const IMPORT_LIMIT = 8;
export const ERROR_BODY_LIMIT = 32_768;

/** Chromium cancels failed modules before retaining their body. Read that URL only on failure. */
export async function errorBody(
  url: string,
  signal: AbortSignal,
  context: LoadContext,
): Promise<string> {
  if (!ownSurface(context, url)) return '';
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
  });
  if (response.status < 400 || !response.body) {
    await response.body?.cancel().catch(() => {});
    return '';
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < ERROR_BODY_LIMIT) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, ERROR_BODY_LIMIT - size);
      chunks.push(chunk);
      size += chunk.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  // Do not expose a partly read secret at the byte cap.
  return size < ERROR_BODY_LIMIT ? Buffer.concat(chunks).toString('utf8') : '';
}

/** Vite's overlay JSON and Metro's JSON error are data, never executable script. */
function payload(body: string): Record<string, unknown> | undefined {
  try {
    const json: unknown = JSON.parse(body);
    if (json && typeof json === 'object') return json as Record<string, unknown>;
  } catch {
    const match = /\bconst error = (\{[^\n]+\})/.exec(body);
    if (match) {
      try {
        return JSON.parse(match[1] ?? '') as Record<string, unknown>;
      } catch {
        /* A cut or non-JSON overlay provides no structured evidence. */
      }
    }
  }
}

/** Metro lists the failing importer first, then its importers, ending at the entry module. */
function metroImports(message: string): string[] {
  const stack = message.split(/\bImport stack(?: \(\d+\))?:\s*\n/)[1];
  if (!stack) return [];
  const files: string[] = [];
  for (const line of stack.split('\n')) {
    if (!line.trim() || /^\s*\|?\s*import\s/.test(line)) continue;
    // A context frame names a directory, not the module which imported its predecessor.
    if (line.includes('(require.context)')) return [];
    if (!/^\s*[^<>]+\.[cm]?[jt]sx?\s*$/.test(line)) return [];
    files.push(line.trim());
  }
  files.reverse();
  const scene = files.findIndex((file) =>
    /(?:^|[/\\])prototype[/\\]scenes\.[cm]?[jt]sx?$/.test(file),
  );
  return scene < 0 ? [] : files.slice(scene);
}

export function moduleError(
  body: string,
  url: string,
  fallback: string,
  context: LoadContext = {},
): LoadFailure {
  const data = payload(body);
  const errors = Array.isArray(data?.errors) ? data.errors : [];
  const first = errors[0] as Record<string, unknown> | undefined;
  const message = stripVTControlCharacters(
    [first?.description, data?.message, body.trimStart().startsWith('<') ? '' : body].find(
      (value): value is string => typeof value === 'string' && !!value.trim(),
    ) ?? fallback,
  );
  let file =
    [data?.id, data?.originModulePath, first?.filename].find(
      (value): value is string => typeof value === 'string' && !!value,
    ) ?? url;
  const base = data?.originModulePath
    ? context.root && workspaceRoot(context.root)
    : devRoot(context, url);
  const absolute = (path: string) =>
    !base || isAbsolute(path) || win32.isAbsolute(path) || /^\w+:/.test(path)
      ? path
      : resolve(base, path);
  file = absolute(file);
  const frames = metroImports(message);
  const imports = frames.length <= IMPORT_LIMIT ? frames.map(absolute) : [];
  return {
    file,
    imports: base && imports.some((part) => !existsSync(withoutQuery(part))) ? [] : imports,
    error: message,
  };
}

/** A real script location, when the browser supplied one; never infer an import from stack order. */
export function errorSource(error: Error): string | undefined {
  return /(?:https?:\/\/[^\s)]+|file:\/\/[^\s)]+):\d+:\d+/
    .exec(error.stack ?? '')?.[0]
    ?.replace(/:\d+:\d+$/, '');
}
