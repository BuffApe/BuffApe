// What publishing a draft and rolling back ask first: which models new calls will use, that work
// already running finishes on its version, and the undo. The dialog adds that it's recorded. The
// container adds the write (`run`); scenes show the same words.
import { useT } from '@buffcore/i18n/react';
import type { ConfirmWords } from '../content/confirms.ts';
import { useProfileWords } from './ProfileBits.tsx';
import type { ProfileVersion } from './profile-types.ts';

type Version = Pick<ProfileVersion, 'version' | 'candidates' | 'choose'>;

export function useProfileConfirms() {
  const t = useT();
  const words = useProfileWords();
  /** "New notes.title calls use version 4: a, b and c." */
  const uses = (purpose: string, v: Version) =>
    t('admin.ai.profiles.confirm.uses', {
      purpose,
      version: v.version,
      models: words.models(v),
    });
  return {
    publish: (purpose: string, draft: Version, published: Version): ConfirmWords => ({
      title: t('admin.ai.profiles.publish.title', { purpose, version: draft.version }),
      changes: [
        uses(purpose, draft),
        t('admin.ai.profiles.confirm.running', { version: published.version }),
      ],
      undo: t('admin.ai.profiles.publish.undo', { version: published.version }),
      ok: t('admin.ai.profiles.publish.action', { version: draft.version }),
      done: t('admin.ai.profiles.publish.done', { purpose, version: draft.version }),
    }),
    rollBack: (purpose: string, published: Version, previous: Version): ConfirmWords => ({
      title: t('admin.ai.profiles.rollBack.title', { purpose, version: previous.version }),
      changes: [
        uses(purpose, previous),
        t('admin.ai.profiles.confirm.running', { version: published.version }),
      ],
      undo: t('admin.ai.profiles.rollBack.undo', { version: published.version }),
      ok: t('admin.ai.profiles.rollBack.action', { version: previous.version }),
      danger: true,
      done: t('admin.ai.profiles.rollBack.done', { purpose, version: previous.version }),
    }),
  };
}
