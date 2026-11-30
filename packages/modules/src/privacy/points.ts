import type { EntityManager } from '@buffcore/db';
import {
  type Ctx,
  hookPoint,
  type PrivacyDeletion,
  type PrivacyExport,
  type RetentionDays,
  registry,
} from '@buffcore/server';

/**
 * Privacy's hook points and its registry of subjects (PRIVACY_SECURITY.md, the kernel contract
 * §8). The kernel knows accounts and members; a package that owns another noun a person's data
 * hangs on (`profiles`' profile, `devices`' device) adds it to `privacySubjects`, so privacy finds
 * an account's subjects of that type before it exports or deletes, and lets a member delete one
 * alone. Each package answers the hook points for its own rows.
 */

/** Who an account's export or deletion is about, read before any package runs. */
export interface AccountPeople {
  accountId: string;
  /** Members: everyone in the account for an export; for a deletion, those who go with it. */
  userIds: readonly string[];
  /**
   * Those members' email addresses, read with them: for a package that keeps rows by address, not
   * by member (a waitlist). Always given by privacy; optional for callers written before it.
   */
  emails?: readonly string[];
  /** The account's subjects of each added type, those being deleted too: `{ profile: [ids] }`. */
  subjects: Readonly<Record<string, readonly string[]>>;
}

/**
 * An account's deletion. Every ID is read before any hook runs, so a hook never looks people up:
 * identity's and the subjects' owners may have deleted them.
 */
export interface AccountDeletion extends AccountPeople {
  anonymousId: string;
}

/** One subject deleted alone (a member deleted one profile of their account). */
export interface SubjectDeletion {
  type: string;
  id: string;
  accountId: string;
  anonymousId: string;
}

/** A noun a package owns that a person's data hangs on: its type is the registry key. */
export interface PrivacySubjectDef {
  /** Its IDs in the account, those being deleted too. */
  ofAccount(ctx: Ctx, accountId: string): Promise<readonly string[]>;
  /** Its name for notices and replies, independent of eligibility for a new deletion request. */
  name?(ctx: Ctx, id: string): Promise<string | null>;
  /** Given when a member may ask to delete one alone, during the product's hold. */
  alone?: {
    /** The account and name of a subject eligible for a new deletion request. */
    find(ctx: Ctx, id: string): Promise<{ accountId: string | null; name: string } | null>;
    /** Mark it deleted while its deletion waits, or (`null`) in use again. */
    setDeleted(em: EntityManager, id: string, at: Date | null): Promise<void>;
  };
}

/** Subjects by type: `privacySubjects.add({ profile: { ofAccount, alone } })`. */
export const privacySubjects = registry<PrivacySubjectDef>('privacy.subjects');

/** Each package's part of an account's export. */
export const onExportAccount = hookPoint<
  (ctx: Ctx, account: AccountPeople) => Promise<PrivacyExport>
>('privacy.onExportAccount', 'all');

/**
 * Delete an account's rows, inside the deletion's transaction (`ctx.em`): marked fields and
 * content go; what stays (events, AI cost rows, audit) is re-keyed to `anonymousId`.
 */
export const onDeleteAccount = hookPoint<
  (ctx: Ctx, account: AccountDeletion) => Promise<PrivacyDeletion>
>('privacy.onDeleteAccount', 'all');

/**
 * Delete one subject's rows, as `onDeleteAccount` does an account's. Its owner answers for its
 * own rows and the hook point it owns (`profiles.onDeleteProfile`); a package that keeps rows by
 * any person's ID (audit, events) forgets the ID, whatever its type.
 */
export const onDeleteSubject = hookPoint<
  (ctx: Ctx, subject: SubjectDeletion) => Promise<PrivacyDeletion>
>('privacy.onDeleteSubject', 'all');

/** The daily retention job: delete rows older than their kind's days. Each package runs alone. */
export const onRetention = hookPoint<(ctx: Ctx, days: RetentionDays) => Promise<void>>(
  'privacy.onRetention',
  'all',
);
