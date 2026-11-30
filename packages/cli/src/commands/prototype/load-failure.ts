import { existsSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { isAbsolute, join, win32 } from 'node:path';
import { productPath } from '../ui/snapshot-location.ts';
import { normalizeSnapshotText } from '../ui/snapshot-normalize.ts';
import { snapshotFailure } from '../ui/snapshot-problems.ts';
import { configuredSnapshotRedact, type SnapshotRedact } from '../ui/snapshot-redaction.ts';
import { type LoadContext, loadLocation } from './load-location.ts';
import { t } from './messages.ts';
import { IMPORT_LIMIT } from './module-errors.ts';
import type { LoadFailure } from './scene-errors.ts';

function redactText(redact: SnapshotRedact, value: string): string {
  try {
    const safe: unknown = JSON.parse(redact(JSON.stringify([value])));
    return Array.isArray(safe) && typeof safe[0] === 'string' ? safe[0] : '[redacted]';
  } catch {
    return '[redacted]';
  }
}

function bareSpecifier(value: string): string | undefined {
  const name = value.split(/[?#]/)[0] ?? value;
  if (name.length > 120) return;
  if (name.startsWith('node:')) return isBuiltin(name) ? name : undefined;
  return /^(?:@[a-z\d][\w.-]*\/[a-z\d][\w.-]*(?:\/[a-z\d][\w.-]*)*|[a-z\d][\w.-]*(?:\/[a-z\d][\w.-]*)+)$/iu.test(
    name,
  )
    ? name
    : undefined;
}

/** Spaces may belong to a filename; only punctuation or the line end can bound an unquoted file. */
function hidePaths(line: string): string {
  line = line.replace(/(["'])([^"'\n]*[/\\][^"'\n]*)\1/gu, '[redacted]');
  line = line.replace(
    /(?:[a-z][a-z\d+.-]*:\/\/[^/\s"'<>]*\/(?:[a-z]:)?|[a-z]:(?=[/\\])|\\\\|(?<![\w/])\/|\[redacted\](?=[^\n"'<>]*[/\\]))[^:\n"'<>]*\.[a-z\d]{1,10}(?::\d+(?::\d+)?)?(?:[?#][^\s"'<>]*)?(?=[:),\]]|$)/giu,
    '[redacted]',
  );
  const unbounded = /\S*[/\\]\S*|\b[a-z][a-z\d+.-]*:\S+/giu.exec(line);
  if (!unbounded) return line;
  const hidden = line.indexOf('[redacted]');
  return `${line.slice(0, hidden >= 0 ? Math.min(hidden, unbounded.index) : unbounded.index)}[redacted]`;
}

/** One diagnostic string, redacted before taking its first line or imposing its display limit. */
export function safeLoadLine(
  root: string,
  _scene: string,
  error: string,
  redact = configuredSnapshotRedact(root),
): string {
  let line = redactText(redact, error).trimStart().split('\n')[0] ?? '';
  line = line.replace(/\[redacted\][?#][^\s"'<>]*/gu, '[redacted]');
  // Redaction removed input controls. NUL marks only validated diagnostic tokens until restoration.
  const tokens: string[] = [];
  const keep = (value: string) => `\u0000${tokens.push(value) - 1}\u0000`;
  const specifier = (value: string) => {
    const name = bareSpecifier(value);
    return name ? keep(name) : value;
  };
  line = line.replace(/\[plugin:[a-z\d:_-]+\]/giu, keep);
  line = line.replace(
    /(\b(?:import|module|package)\s+)(["'])([^"'<>]+)\2/giu,
    (_all, prefix: string, quote: string, value: string) =>
      `${prefix}${quote}${specifier(value)}${quote}`,
  );
  line = line.replace(
    /(\b(?:import|module|package)\s+)([^\s"'<>]+)/giu,
    (_all, prefix: string, value: string) => `${prefix}${specifier(value)}`,
  );
  line = line.replace(
    /(?<![/\\\w.])(?:@[a-z\d][a-z\d_.-]*\/[a-z\d][a-z\d_.-]*(?:\/[a-z\d][a-z\d_.-]*)*|node:[a-z\d_/-]+)(?:[?#][^\s"'<>]*)?/giu,
    specifier,
  );
  line = hidePaths(line).replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: restore private markers before publishing.
    /\u0000(\d+)\u0000/gu,
    (_all, index: string) => tokens[Number(index)] ?? '',
  );
  return redactText(redact, line || t('prototype.renderFailed')).slice(0, 300);
}

/** Keep project files relative. URLs have no credentials, query or fragment, or machine paths. */
function source(root: string, input: string, redact: SnapshotRedact, context: LoadContext): string {
  const original = normalizeSnapshotText(input).replaceAll('\\', '/');
  input = redactText(redact, original);
  const own = normalizeSnapshotText(root).replaceAll('\\', '/');
  const safeRoot = redactText(redact, own);
  // Redact before removing the root too: a secret can span the root and the filename.
  if (original.startsWith(`${own}/`) && input.startsWith(`${safeRoot}/`))
    input = input.slice(safeRoot.length + 1);
  const path = loadLocation(root, input, context);
  if (/^https?:/.test(path)) return redactText(redact, path).slice(0, 300);
  // Only known project files may carry path segments; never reinterpret an outside basename.
  if (isAbsolute(path) || win32.isAbsolute(path) || /^file:/i.test(path)) return '';
  const relative = productPath(root, path);
  if (!relative) return '';
  if (!relative.includes('[redacted]') && !existsSync(join(root, relative))) return '';
  return (
    snapshotFailure(root, [{ path: relative, line: 1, detail: t('prototype.moduleFailed') }], {
      redact,
    }).findings[0]?.path.slice(0, 300) ?? ''
  );
}

/** Every field uses the same configured redaction and location policy as a problem's detail. */
export function safeLoadFailure(
  root: string,
  scene: string,
  failure: LoadFailure,
  context: LoadContext = {},
): LoadFailure {
  const redact = configuredSnapshotRedact(root);
  const file = source(root, failure.file, redact, context) || '[redacted]';
  const imports =
    failure.imports.length > IMPORT_LIMIT
      ? []
      : failure.imports.map((part) => source(root, part, redact, context) || '[redacted]');
  const complete =
    imports.length <= IMPORT_LIMIT &&
    imports.at(-1) === file &&
    imports.every((part) => !part.includes('[redacted]') && !/^https?:/.test(part));
  return {
    file,
    imports: complete ? imports : [],
    error: safeLoadLine(root, scene, failure.error, redact),
  };
}
