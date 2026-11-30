import type { EventDelivery } from '@buffcore/modules/events';
import { accountMembers } from '@buffcore/modules/identity';
import { notify } from '@buffcore/modules/notifications';
import type { JobDef, NotificationKindDef } from '@buffcore/server';
import { NoteEntity } from './entity.ts';

/** "Note ready": a note was written on a shared device, so the account's members hear of it. */
export const NOTE_READY = 'notes.ready';

/** The job that sends it: a subscriber of `note_created`, with the event as its payload. */
export const NOTE_READY_JOB = 'notes.ready';

/** Its email: a subject and one line, in the member's language (no note text in any message). */
const email = {
  key: 'notes.ready',
  subject: (_props: unknown, { t, productName }: EmailCtx) =>
    t('notes.ready.subject', { product: productName }),
  Body: ({ ctx }: { ctx: EmailCtx }) => ctx.t('notes.ready.email', { product: ctx.productName }),
};
type EmailCtx = {
  t: (key: string, values?: Record<string, unknown>) => string;
  productName: string;
};

export const noteReady: NotificationKindDef = {
  description: "Tells an account's members that a note was written on one of its shared devices.",
  label: 'notes.ready.label',
  to: ['member'],
  channels: ['email', 'push', 'in-app'],
  email,
  text: (_data, t) => ({ title: t('notes.ready.title'), body: t('notes.ready.body'), link: '/' }),
};

/**
 * A note was written: when a profile wrote it (on a shared device), tell the account's members.
 * Its notifications are written in the job's transaction, so a second run of the same delivery
 * after a failure sends nothing twice.
 */
export const noteReadyJob: JobDef = {
  name: NOTE_READY_JOB,
  on: 'note_created',
  async run(payload, ctx) {
    const { subject } = payload as EventDelivery;
    const note = subject ? await ctx.em.findOne(NoteEntity, { id: subject.id }) : null;
    if (!note?.profileId) return;
    const members = await accountMembers(ctx.em, note.accountId);
    if (members.length === 0) return;
    const to = members.map((m) => ({ kind: 'member' as const, id: m.userId }));
    await notify(ctx, NOTE_READY, to, {}, { profileId: note.profileId });
  },
};
