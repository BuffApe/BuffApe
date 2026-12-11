/**
 * The live lane's scrubber, run on every line of a record and on the summary before they are
 * kept as fixtures: the toy folder, the home folder, the user name and the machine name become
 * fixed placeholders (in any spelling: either slash, any case, the short 8.3 form on Windows), and
 * so does any `<drive>:\Users\<name>` segment; any email becomes
 * `person@example.com`; a value of 32 characters or more under a key naming a token, key, secret,
 * password, cookie or authorization is removed. `unscrub` puts a replay's own folder back where
 * the toy folder was, so the record replays.
 */
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';

export const TOY = '<toy>';
export interface Places {
  toy: string;
  home: string;
  user: string;
  host: string;
}

export function placesNow(toy: string): Places {
  let user = '';
  try {
    user = userInfo().username;
  } catch {
    /* No user name to scrub. */
  }
  return { toy, home: homedir(), user, host: hostname() };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const flags = process.platform === 'win32' ? 'gi' : 'g';

/** A Windows path's short (8.3) form, from cmd's `%~sI`; null elsewhere or when none. */
export function shortPath(path: string): string | null {
  if (process.platform !== 'win32' || /["%]/.test(path)) return null;
  const listed = spawnSync('cmd.exe', ['/d', '/c', `for %I in ("${path}") do @echo %~sI`], {
    encoding: 'utf8',
    windowsHide: true,
    windowsVerbatimArguments: true,
    timeout: 5000,
  });
  const short = listed.status === 0 ? listed.stdout.trim() : '';
  return short && !short.includes('\n') ? short : null;
}

/** A path in every spelling: as given, its real path, its short form, with either slash. */
function spellings(path: string): string[] {
  const forms = new Set([path]);
  try {
    forms.add(realpathSync.native(path));
  } catch {
    /* A folder gone keeps its given spelling. */
  }
  for (const form of [...forms]) {
    const short = shortPath(form);
    if (short) forms.add(short);
  }
  for (const form of [...forms]) {
    forms.add(form.replaceAll('\\', '/'));
    forms.add(form.replaceAll('/', '\\'));
  }
  return [...forms].filter((form) => form.length > 3).sort((a, b) => b.length - a.length);
}

const EMAIL =
  /[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){0,8}\.\p{L}{2,24}/gu;
const TOKEN_KEY = /token|key|secret|password|cookie|authorization/i;

export function scrubber(places: Places) {
  const rules: [RegExp, string][] = [
    ...spellings(places.toy).map((p): [RegExp, string] => [new RegExp(escaped(p), flags), TOY]),
    ...spellings(places.home).map((p): [RegExp, string] => [
      new RegExp(escaped(p), flags),
      '<home>',
    ]),
    // Any other user's folder, long or short form, either slash.
    [/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'<>]+/gi, '<home>'],
    // Short names would match ordinary words: only three characters or more, as a whole word.
    ...[places.user, places.host]
      .map((name, at) => [name, at ? '<host>' : '<user>'] as const)
      .filter(([name]) => name.length >= 3)
      .map(([name, mark]): [RegExp, string] => [
        new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`, flags),
        mark,
      ]),
  ];
  const text = (value: string) => {
    let out = value;
    for (const [pattern, mark] of rules) out = out.replace(pattern, mark);
    return out.replace(EMAIL, 'person@example.com');
  };
  const value = (item: unknown): unknown => {
    if (typeof item === 'string') return text(item);
    if (Array.isArray(item)) return item.map(value);
    if (typeof item !== 'object' || item === null) return item;
    const kept: [string, unknown][] = [];
    for (const [key, inner] of Object.entries(item)) {
      if (TOKEN_KEY.test(key) && typeof inner === 'string' && inner.length >= 32) continue;
      kept.push([text(key), value(inner)]);
    }
    return Object.fromEntries(kept);
  };
  return { text, value };
}

/** A JSONL record with every line scrubbed. */
export function scrubRecord(record: string, places: Places): string {
  const { value } = scrubber(places);
  return record
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.stringify(value(JSON.parse(line))))
    .join('\n')
    .concat('\n');
}

/** The placeholder and the path after it, in either slash (a record made on Windows has `\`). */
const TOY_PATH = /<toy>((?:[\\/][\w.-]+)*)/g;

/**
 * A scrubbed record with the toy folder's placeholder replaced by `folder`, and the path after it
 * written with `/`, which every system reads as a separator, so a record replays on any system.
 */
export function unscrub(record: string, folder: string): string {
  const toy = folder.replaceAll('\\', '/');
  const put = (item: unknown): unknown =>
    typeof item === 'string'
      ? item.replace(TOY_PATH, (_, path: string) => toy + path.replaceAll('\\', '/'))
      : Array.isArray(item)
        ? item.map(put)
        : typeof item === 'object' && item !== null
          ? Object.fromEntries(Object.entries(item).map(([key, inner]) => [key, put(inner)]))
          : item;
  return record
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.stringify(put(JSON.parse(line))))
    .join('\n')
    .concat('\n');
}
