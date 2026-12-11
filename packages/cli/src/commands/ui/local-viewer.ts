import { type Viewer, viewerSchema } from '@buffcore/contracts/workbench';
import { hostGit } from '../safe-git.ts';

// On `ape ui` the person at the machine is the repository's Git identity: a choice or approval made
// for them records `user.email` as its `by`. The studio starts the read when it starts; a studio
// that never started it names no one by Git. An identity with an email is kept for good; one
// without (none set yet, or a read that failed) is read again by a later request, at most once
// every 30 s, so a person who sets `user.email` is named without a restart.
type Person = { email?: string; name?: string };
type Known = { person: Person; reading?: Promise<void>; tried: number };
const people = new Map<string, Known>();

/** How long a request waits for a read still running; past it, it answers without the identity. */
export const PERSON_WAIT_MS = 2000;
/** How soon an identity without an email is read again. */
export const PERSON_RETRY_MS = 30_000;

/** A monotonic clock in milliseconds. */
type Clock = () => number;
const monotonic: Clock = () => performance.now();

export interface PersonOptions {
  waitMs?: number;
  now?: Clock;
}

async function readPerson(root: string): Promise<Person> {
  const person: Person = {};
  const text = await hostGit(root, ['config', '--get-regexp', '^user\\.(email|name)$'], {
    timeout: 10_000,
  }).catch(() => '');
  // Later lines are the more local settings, as `git config user.email` would answer.
  for (const line of text.split('\n')) {
    const [key, ...value] = line.trim().split(' ');
    const words = value.join(' ').trim();
    if (words && key === 'user.email') person.email = words;
    if (words && key === 'user.name') person.name = words;
  }
  return person;
}

const found = ({ email }: Person) =>
  email !== undefined && viewerSchema.shape.email.safeParse(email).success;

function readIfDue(root: string, known: Known, now: Clock): void {
  if (found(known.person) || known.reading || now() - known.tried < PERSON_RETRY_MS) return;
  known.tried = now();
  known.reading = readPerson(root).then((person) => {
    known.person = person;
    known.reading = undefined;
  });
}

/** The studio's start: begins reading the local person, so a request rarely waits for it. */
export function startLocalViewer(root: string, now: Clock = monotonic): void {
  const known = people.get(root) ?? { person: {}, tried: -Infinity };
  people.set(root, known);
  readIfDue(root, known, now);
}

function bounded(read: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<void>((done) => {
    timer = setTimeout(done, ms);
  });
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

/** The local viewer, named by Git; unchanged when Git names no one a viewer can be, or not yet. */
export async function localViewer(
  root: string,
  viewer?: Viewer,
  { waitMs = PERSON_WAIT_MS, now = monotonic }: PersonOptions = {},
): Promise<Viewer | undefined> {
  const known = people.get(root);
  if (!viewer || !known) return viewer;
  readIfDue(root, known, now);
  if (known.reading) await bounded(known.reading, waitMs);
  const { email, name } = known.person;
  const named = { ...viewer, ...(name ? { name } : {}), ...(email ? { email } : {}) };
  return viewerSchema.safeParse(named).success ? named : viewer;
}
