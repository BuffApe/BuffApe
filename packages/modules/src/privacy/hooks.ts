import { type Contribution, dropDeadJobsNaming, dropOldDeadJobs } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import { forgetOf } from '../shared/privacy.ts';
import { PrivacyRequest } from './entities.ts';
import { exportKey } from './export.ts';
import { onDeleteAccount, onDeleteSubject, onExportAccount, onRetention } from './points.ts';
import { toRequest } from './requests.ts';

/**
 * Privacy's part of privacy, for its own table and the kernel's job queue. An account's export
 * lists its requests. A deletion that runs is re-keyed before the hooks (deletion.ts); these
 * delete the other requests about what goes, an account's exports with their files, and the dead
 * jobs that name who goes (their payload and actor hold IDs). Each day, exports past their date
 * lose their file and say expired, and dead jobs past `DEAD_JOB_DAYS` go.
 */
export const ownHooks: Contribution[] = [
  onExportAccount.add(async (ctx, { accountId }) => {
    const rows = await ctx.em.find(PrivacyRequest, { accountId }, { orderBy: { id: 'asc' } });
    return { json: { 'privacy/requests.json': rows.map(toRequest) } };
  }),
  onDeleteSubject.add(async (ctx, subject) => {
    await ctx.em.nativeDelete(PrivacyRequest, { subjectId: subject.id });
    await dropDeadJobsNaming(ctx.em, forgetOf(subject).ids);
    return {};
  }),
  onDeleteAccount.add(async (ctx, subject) => {
    const { accountId } = subject;
    const exports = await ctx.em.find(
      PrivacyRequest,
      { accountId, type: 'export' },
      { fields: ['id'] },
    );
    await ctx.em.nativeDelete(PrivacyRequest, { accountId });
    await dropDeadJobsNaming(ctx.em, forgetOf(subject).ids);
    // Every export's key, ready or not: one being made may have stored its file already.
    return { storageKeys: exports.map((r) => exportKey(r.id)) };
  }),
  onRetention.add(async (ctx) => {
    await dropOldDeadJobs(ctx.em);
    const expired = await ctx.em.find(
      PrivacyRequest,
      { type: 'export', status: 'ready', expiresAt: { $lte: new Date() } },
      { fields: ['id'] },
    );
    if (!expired.length) return;
    const storage = createStorage(ctx.app.env);
    for (const { id } of expired) {
      await storage.remove(exportKey(id));
      await ctx.em.nativeUpdate(
        PrivacyRequest,
        { id, status: 'ready' },
        { status: 'expired', fileKey: null },
      );
    }
  }),
];
