/**
 * The studio's own writes during the turn (`studioWrote`), for the after-turn check. A guarded path
 * the studio wrote must end as the studio last wrote it, not as it was at the start: the agent
 * writing back the start bytes is a change, and the path goes back to the studio's bytes.
 */
import { createHash } from 'node:crypto';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { type Entry, fileEntry, fold, MISSING, readEntry, sameEntry } from './turn-check-files.ts';
import { type Guard, studioRecord, under } from './turn-check-paths.ts';

/**
 * Records the studio's own write during the turn: an absolute path below a place, as given to
 * `noteTurn`, and the bytes the studio wrote there (undefined when it removed the file). The last
 * bytes recorded are that path's expected end state.
 */
export type StudioWrote = (path: string, bytes: Buffer | undefined) => void;

/** The studio's writes, by folded absolute path: the path as given and its last bytes. */
export type Wrote = Map<string, { path: string; bytes?: Buffer }>;

export const wroteKey = (path: string) => fold(resolve(path));

/** Where the studio's writes are looked up: a place's live name, real folder and the record. */
interface Where {
  base: string;
  id: { real: string };
  wrote: Wrote;
}

/** What the studio last wrote at `path`, as an entry with the noted mode; undefined if nothing. */
function studioEnd(place: Where, path: string, noted?: Entry): Entry | undefined {
  const wrote = place.wrote.get(wroteKey(join(place.base, path)));
  if (!wrote) return undefined;
  const mode = noted?.kind === 'file' ? noted.mode : 0o644;
  return wrote.bytes ? fileEntry(wrote.bytes, mode, true) : MISSING;
}

/**
 * The index entry (`mode id stage`, turn-check-git.ts) is the one the studio's own last write at
 * `path` makes: its bytes at stage 0 as a file, or no entry when it removed the path.
 */
export function studioIndexed(place: Where, path: string, entry?: string): boolean {
  const wrote = place.wrote.get(wroteKey(join(place.base, path)));
  if (!wrote?.bytes) return !!wrote && entry === undefined;
  const id = /^100(?:644|755) ([0-9a-f]+) 0$/.exec(entry ?? '')?.[1] ?? '';
  const hash = createHash(id.length === 64 ? 'sha256' : 'sha1');
  return id === hash.update(`blob ${wrote.bytes.length}\0`).update(wrote.bytes).digest('hex');
}

/** The studio wrote `path` and it still holds what the studio wrote; `found` is its entry now. */
export async function studio(place: Where, path: string, found?: Entry): Promise<boolean> {
  const end = studioEnd(place, path);
  return !!end && sameEntry(end, found ?? (await readEntry(join(place.id.real, path))));
}

interface Guarded extends Where {
  guarded: Map<string, Entry>;
  guard: Guard;
  skip: string[];
}

/** Where a guarded `path` must end: the studio's last write there, or its entry at the start. */
export const endOf = (place: Guarded, path: string): Entry => {
  const start = place.guarded.get(path);
  return studioEnd(place, path, start) ?? start ?? MISSING;
};

/** Guarded paths the studio wrote in this place, not already among `met` under another case. */
export function studioPaths(place: Guarded, met: string[]): string[] {
  const seen = new Set(met.map(fold));
  const paths: string[] = [];
  for (const { path } of place.wrote.values()) {
    const rel = relative(place.base, path).split('\\').join('/');
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || seen.has(fold(rel))) continue;
    if (place.guard.path(rel) && !studioRecord(rel) && !place.skip.some((s) => under(rel, s)))
      paths.push(rel);
  }
  return paths;
}
