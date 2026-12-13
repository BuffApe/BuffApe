// The install ID: a random ID with the date it was made, kept in two places (the settings file and
// the studio's browser storage), so losing one doesn't make one installation look new. `settle`
// runs on each start:
//   both the same       -> nothing
//   one missing         -> the other is copied into it
//   both, but different -> the older `since` wins, in both; `merged` names the replaced ID
//   neither             -> a new one, dated now, in both
// A stored value that isn't a well-formed install counts as missing.

export interface Install {
  id: string;
  since: string;
}

/** One place an install is kept. `read` may hand back anything it found. */
export interface InstallStore {
  read(): Install | null;
  write(install: Install): void;
}

export interface Settled {
  install: Install;
  /** The ID that was replaced, for `install_merged { from }`. */
  merged?: string;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The stored value as an install, or null when it is missing or malformed. */
export function asInstall(value: unknown): Install | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id, since } = value as Record<string, unknown>;
  if (typeof id !== 'string' || !ID.test(id)) return null;
  if (typeof since !== 'string' || Number.isNaN(Date.parse(since))) return null;
  return { id, since };
}

const fresh = (now: Date): Install => ({ id: crypto.randomUUID(), since: now.toISOString() });

/** Brings both places to one install, by the rule above. */
export function settle(first: InstallStore, second: InstallStore, now = new Date()): Settled {
  const a = asInstall(first.read());
  const b = asInstall(second.read());
  if (a && b) {
    if (a.id === b.id && a.since === b.since) return { install: a };
    // Ties go to the smaller ID, so both places pick the same one.
    const older = Date.parse(a.since) - Date.parse(b.since) || (a.id <= b.id ? -1 : 1);
    const [install, replaced] = older < 0 ? [a, b] : [b, a];
    first.write(install);
    second.write(install);
    // One ID with two dates keeps the older date and merges nothing.
    return replaced.id === install.id ? { install } : { install, merged: replaced.id };
  }
  const install = a ?? b ?? fresh(now);
  if (!a) first.write(install);
  if (!b) second.write(install);
  return { install };
}

/** Makes a new ID in both places, with no merge. */
export function reset(first: InstallStore, second: InstallStore, now = new Date()): Install {
  const install = fresh(now);
  first.write(install);
  second.write(install);
  return install;
}
