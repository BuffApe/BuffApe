import type { App, Ctx, Subject } from '@buffcore/server';
import { accountMembers, accountUserIds, findPeople } from '../identity/index.ts';
import { type AccountPeople, privacySubjects } from './points.ts';

/**
 * Who an export or a deletion is about, read before any package's hook runs: identity's members,
 * and each subject type's IDs in the account from its owner (`privacySubjects`).
 */

/** The account's subjects by type, those being deleted too. */
async function subjectsOf(ctx: Ctx, accountId: string): Promise<AccountPeople['subjects']> {
  const subjects: Record<string, readonly string[]> = {};
  for (const [type, def] of privacySubjects.entries(ctx.app)) {
    subjects[type] = await def.ofAccount(ctx, accountId);
  }
  return subjects;
}

/** The members' addresses, read before identity's hook deletes them. */
const emailsOf = async (ctx: Ctx, userIds: readonly string[]) =>
  (await findPeople(ctx.em, userIds)).map((p) => p.email);

/** Who an account's export is about: every member, and its subjects. */
export async function exportPeople(ctx: Ctx, accountId: string): Promise<AccountPeople> {
  const members = await accountMembers(ctx.em, accountId);
  const userIds = members.map((m) => m.userId);
  const emails = await emailsOf(ctx, userIds);
  return { accountId, userIds, emails, subjects: await subjectsOf(ctx, accountId) };
}

/**
 * Who goes with an account: the members in no other account and not staff (identity's
 * `accountUserIds`), and every subject of it.
 */
export async function deletionPeople(ctx: Ctx, accountId: string): Promise<AccountPeople> {
  const userIds = await accountUserIds(ctx, accountId);
  const emails = await emailsOf(ctx, userIds);
  return { accountId, userIds, emails, subjects: await subjectsOf(ctx, accountId) };
}

/** How one subject of this type is deleted alone; undefined when no package lets a member. */
export const aloneOf = (app: App, type: string) => privacySubjects.entries(app).get(type)?.alone;

/** A subject's name, for an email about it; null when it has none or is gone. */
export async function subjectName(ctx: Ctx, subject: Subject | null): Promise<string | null> {
  if (!subject) return null;
  const def = privacySubjects.entries(ctx.app).get(subject.type);
  if (def?.name) return def.name(ctx, subject.id);
  const found = await def?.alone?.find(ctx, subject.id);
  return found?.name ?? null;
}
