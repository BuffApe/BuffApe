// Publishing a draft and rolling back, each asked first in the purpose's confirm; done, the
// purpose's history opens and says which version new calls use.
import {
  getAiProfileDraft,
  getAiProfileHistory,
  getAiProfileReplay,
  listAiProfiles,
  publishAiProfile,
  rollBackAiProfile,
} from '@buffcore/contracts/ai';
import { useAction } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import type { PurposePage } from './ProfilesMap.ts';
import { useProfileConfirms } from './profile-confirms.ts';
import type { ProfileVersion } from './profile-types.ts';

type Version = Pick<ProfileVersion, 'version' | 'candidates' | 'choose'>;

/** Every read a published version changes. */
export const PROFILE_READS = [
  listAiProfiles.path,
  getAiProfileHistory.path,
  getAiProfileDraft.path,
  getAiProfileReplay.path,
];

export function useProfileWrites({ purpose, confirm, go }: PurposePage) {
  const { api } = useAdmin();
  const words = useProfileConfirms();
  const publish = useAction(api, publishAiProfile, PROFILE_READS);
  const rollBack = useAction(api, rollBackAiProfile, PROFILE_READS);
  const params = { purpose };
  return {
    /** Asks, then publishes the draft; `before` runs first (the draft's last edits saved). */
    publish: (draft: Version, published: Version, before?: () => Promise<unknown>) =>
      confirm.ask({
        ...words.publish(purpose, draft, published),
        run: async () => {
          await before?.();
          await publish.mutateAsync({ params });
          go('history');
        },
      }),
    /** Asks, then publishes `previous` again in place of `published`. */
    rollBack: (published: Version, previous: Version) =>
      confirm.ask({
        ...words.rollBack(purpose, published, previous),
        run: () => rollBack.mutateAsync({ params, body: { version: previous.version } }),
      }),
  };
}
