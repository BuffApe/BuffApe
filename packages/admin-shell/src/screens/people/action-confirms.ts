// What People's safe actions ask first (v0.6): resending a member's email check, and pausing and
// resuming a profile. Removing a device asks with v0.5's words (tabs/confirms.ts). The dialog adds
// that it's recorded; the container (S27) adds the write (`run`); scenes show the same words.
import { useT } from '@buffcore/i18n/react';
import type { ConfirmWords } from '../content/confirms.ts';

export function usePeopleActions() {
  const t = useT();
  return {
    resend: ({ name, email }: { name: string; email: string }): ConfirmWords => ({
      title: t('admin.people.confirm.resendTitle', { name }),
      changes: [
        t('admin.people.confirm.resendSends', { email }),
        t('admin.people.confirm.resendOld'),
      ],
      undo: t('admin.people.confirm.resendUndo'),
      ok: t('admin.people.email.resend'),
      done: t('admin.people.confirm.resendDone', { email }),
    }),
    pause: (name: string): ConfirmWords => ({
      title: t('admin.people.confirm.pauseTitle', { name }),
      changes: [
        t('admin.people.confirm.pauseRefused', { name }),
        t('admin.people.confirm.pauseLive', { name }),
        t('admin.people.confirm.pauseKept'),
      ],
      undo: t('admin.people.confirm.pauseUndo', { name }),
      ok: t('admin.people.profiles.pause'),
      done: t('admin.people.confirm.pauseDone', { name }),
    }),
    resume: (name: string): ConfirmWords => ({
      title: t('admin.people.confirm.resumeTitle', { name }),
      changes: [t('admin.people.confirm.resumeUse', { name })],
      undo: t('admin.people.confirm.resumeUndo', { name }),
      ok: t('admin.people.profiles.resume'),
      done: t('admin.people.confirm.resumeDone', { name }),
    }),
  };
}
