/**
 * A permission request as the studio's call: built from the tool's kind and its full input,
 * merged with what its earlier `tool_call` announced, never from its title. A command becomes the
 * shell's (PowerShell on Windows), files become paths, a fetch its URL, a mode change its mode;
 * a question or an unknown kind is named so. Plain Node only.
 */
import { absolutePath, inputPaths } from './paths.ts';
import type { AcpQuirk } from './quirks.ts';
import type { KnownCall } from './tools.ts';

export interface StudioCall {
  tool: string;
  input: Record<string, unknown>;
  /** A question's text, shortened, for the person's card. */
  excerpt?: string;
}

const KNOWN = ['execute', 'edit', 'delete', 'move', 'read', 'search', 'fetch', 'switch_mode'];
const EXCERPT = 200;

const texts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string');

/** One word as the shell reads it back: quoted when it holds anything but plain characters. */
function quoted(word: string, powershell: boolean): string {
  if (/^[\w@%+=:,./\\-]+$/.test(word)) return word;
  return powershell ? `'${word.replaceAll("'", "''")}'` : `'${word.replaceAll("'", `'\\''`)}'`;
}

/**
 * The command line an `execute` call runs (from `command` or `cmd`), or null when it names none
 * or any part of it isn't a string: never a shortened command.
 */
export function commandLine(input: Record<string, unknown>, powershell: boolean): string | null {
  const strings = (value: unknown) =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');
  if (input.args != null && !strings(input.args)) return null;
  const args = texts(input.args) ? input.args : [];
  const command = input.command ?? input.cmd;
  if (typeof command === 'string' && command)
    return [command, ...args.map((arg) => quoted(arg, powershell))].join(' ');
  if (texts(command))
    return [...command, ...args].map((word) => quoted(word, powershell)).join(' ');
  return null;
}

/** Every path the call names, as absolute paths. */
export function callPaths(call: KnownCall, cwd: string): string[] {
  const named = [...call.locations.map((location) => location?.path), ...inputPaths(call.input)];
  const paths = named.flatMap((path) => absolutePath(path, cwd) ?? []);
  return [...new Set(paths)];
}

function excerptOf(call: KnownCall): string {
  const input = call.input;
  const said = call.content.flatMap((item) =>
    item.type === 'content' && item.content.type === 'text' ? [item.content.text] : [],
  );
  const asked = ['question', 'message', 'prompt'].flatMap((field) =>
    typeof input[field] === 'string' ? [input[field] as string] : [],
  );
  const text = [...said, ...asked].join(' ').trim() || call.title || '';
  return text.length > EXCERPT ? `${text.slice(0, EXCERPT - 1)}…` : text;
}

/** Whether a request is a question to the person rather than a tool to run. */
export function isQuestion(call: KnownCall, cwd: string, quirk: AcpQuirk): boolean {
  const known = !!call.kind && KNOWN.includes(call.kind);
  if (quirk.questionsAsPermissions && !known) return true;
  if (known) return false;
  const url = typeof call.input.url === 'string' && call.input.url;
  return !commandLine(call.input, false) && !url && callPaths(call, cwd).length === 0;
}

export function studioCall(
  call: KnownCall,
  cwd: string,
  quirk: AcpQuirk,
  platform: NodeJS.Platform = process.platform,
): StudioCall {
  if (isQuestion(call, cwd, quirk))
    return { tool: 'question', input: {}, excerpt: excerptOf(call) };
  const kind = call.kind ?? '';
  const unknown = { tool: 'unknown', input: { kind } };
  if (kind === 'execute') {
    const powershell = platform === 'win32';
    const command = commandLine(call.input, powershell);
    return command ? { tool: powershell ? 'PowerShell' : 'Bash', input: { command } } : unknown;
  }
  if (['edit', 'delete', 'move', 'read', 'search'].includes(kind)) {
    const paths = callPaths(call, cwd);
    if (!paths.length && kind !== 'search') return unknown;
    const tool = ['read', 'search'].includes(kind) ? 'Read' : 'Edit';
    return { tool, input: { file_path: paths[0] ?? cwd, paths: paths.length ? paths : [cwd] } };
  }
  if (kind === 'fetch')
    return typeof call.input.url === 'string' && call.input.url
      ? { tool: 'WebFetch', input: { url: call.input.url } }
      : unknown;
  if (kind === 'switch_mode') {
    const mode = ['mode', 'modeId', 'mode_id'].map((field) => call.input[field]);
    return { tool: 'mode', input: { mode: mode.find((m) => typeof m === 'string') ?? '' } };
  }
  return unknown;
}
