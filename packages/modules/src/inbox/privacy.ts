import type { Contribution, Ctx, PrivacyDeletion, PrivacyExport } from '@buffcore/server';
import {
  type AccountDeletion,
  onDeleteAccount,
  onDeleteSubject,
  onExportAccount,
  type SubjectDeletion,
} from '../privacy/index.ts';
import { forgetOf } from '../shared/privacy.ts';
import { ProblemReport } from './entities.ts';
import { REPORT, toReport } from './reports.ts';

/**
 * The inbox's part of privacy requests (PRIVACY_SECURITY.md). Items are staff's work, so an export
 * leaves them out: the module that opened an item exports what is the person's, and a safety flag
 * must never reach a family. An account's export lists its reports that landed in Support, with
 * their text; a report that landed as a flag stays out, as flags do. Deleting a person deletes
 * their reports and the items about them (their subject and detail are about that person), with
 * the AI drafts about their reports (a drafted reply may quote one), and replaces their ID where
 * they resolved an item with the request's anonymous ID. Nothing expires on its own.
 */

async function exportReports(ctx: Ctx, { accountId }: { accountId: string }) {
  const rows = await ctx.em.execute<Record<string, unknown>[]>(
    `select r.* from problem_reports r join inbox_items i on i.id = r.item_id
     where r.account_id = ? and i.kind = ? order by r.id`,
    [accountId, REPORT],
  );
  if (!rows.length) return {};
  const reports = rows.map((row) => toReport(ctx.em.map(ProblemReport, row as never)));
  return { json: { 'inbox/reports.json': reports } } satisfies PrivacyExport;
}

async function forgetItems(
  ctx: Ctx,
  subject: SubjectDeletion | AccountDeletion,
): Promise<PrivacyDeletion> {
  const { ids, anonymousId: anon } = forgetOf(subject);
  // A report's item, and the AI drafts about it (`item:<id>`: a drafted reply may quote them).
  await ctx.em.execute(
    `with theirs as (select item_id from problem_reports
       where account_id = any(array[?]::uuid[]) or profile_id = any(array[?]::uuid[])
         or user_id = any(array[?]::uuid[]))
     delete from inbox_items
     where account_id = any(array[?]::uuid[]) or profile_id = any(array[?]::uuid[])
       or id in (select item_id from theirs)
       or ref in (select 'item:' || item_id from theirs)`,
    [ids, ids, ids, ids, ids],
  );
  await ctx.em.execute(
    `delete from problem_reports
     where account_id = any(array[?]::uuid[]) or profile_id = any(array[?]::uuid[])
       or user_id = any(array[?]::uuid[])`,
    [ids, ids, ids],
  );
  await ctx.em.execute(
    'update inbox_items set resolved_by = ? where resolved_by = any(array[?]::text[])',
    [anon, ids],
  );
  return {};
}

export const inboxPrivacy: Contribution[] = [
  onExportAccount.add(exportReports),
  onDeleteSubject.add(forgetItems),
  onDeleteAccount.add(forgetItems),
];
