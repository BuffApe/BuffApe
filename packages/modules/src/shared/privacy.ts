import type { AccountDeletion, AccountPeople, SubjectDeletion } from '../privacy/index.ts';

/**
 * What the modules' privacy hooks share (PRIVACY_SECURITY.md): who a deletion is about, as the
 * IDs it replaces with the request's anonymous ID, and the day a retention period ends.
 */

export type { AccountDeletion, SubjectDeletion };

/** What a deletion replaces: every ID it names, and the request's anonymous ID that takes their place. */
export interface Forget {
  ids: string[];
  anonymousId: string;
  /** The IDs as one regular expression, to replace them inside JSON and text. */
  pattern: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Everyone an export or a deletion is about: its members and its subjects of every type. */
export const peopleOf = (people: AccountPeople): string[] => [
  ...people.userIds,
  ...Object.values(people.subjects).flat(),
];

/**
 * The IDs a deletion names: one subject's, or an account's with its members' and its subjects'.
 * Each is a UUID (the anonymous ID too, since ID columns are `uuid`), which also keeps the pattern
 * a plain list.
 */
export function forgetOf(subject: SubjectDeletion | AccountDeletion): Forget {
  const ids = 'type' in subject ? [subject.id] : [subject.accountId, ...peopleOf(subject)];
  for (const id of [...ids, subject.anonymousId]) {
    if (!UUID.test(id)) throw new Error(`A privacy deletion names "${id}", which is not a UUID`);
  }
  return { ids, anonymousId: subject.anonymousId, pattern: ids.join('|') };
}

/** The moment a retention period of `days` started: rows from before it go. */
export const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000);
