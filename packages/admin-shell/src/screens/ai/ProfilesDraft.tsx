// A purpose's draft read from the API and saved as it is edited: each change shows at once and is
// saved after a short pause (only when every number is in range). Comparing and publishing save
// what is waiting first. A running comparison is read again until it is done.
import {
  discardAiProfileDraft,
  getAiProfileDraft,
  ProfileSpec,
  saveAiProfileDraft,
  startAiProfileReplay,
} from '@buffcore/contracts/ai';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useEffect, useRef, useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { Banner } from '../../components/Banner.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { BackButton } from '../content/labels.tsx';
import { ProfileDraftView } from './ProfileDraftView.tsx';
import {
  draftShown,
  type PurposePage,
  REPLAY_POLL_MS,
  SAVE_MS,
  specOf,
  useWho,
} from './ProfilesMap.ts';
import { PROFILE_READS, useProfileWrites } from './ProfilesWrites.ts';

const valid = (spec: ProfileSpec) => ProfileSpec.safeParse(spec).success;

/**
 * The draft's edits: shown at once, saved after a pause (or when the page closes), and saved now
 * before an action. A save that fails goes to `onFail`.
 */
function useDraftEdits(
  purpose: string,
  saved: ProfileSpec | undefined,
  onFail: (error: unknown) => void,
) {
  const { api } = useAdmin();
  const save = useAction(api, saveAiProfileDraft, PROFILE_READS);
  const [edit, setEdit] = useState<ProfileSpec | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** A valid edit not saved yet: saved when the page closes before its pause ends. */
  const waiting = useRef<ProfileSpec | null>(null);
  const write = async (body: ProfileSpec) => {
    waiting.current = null;
    await save.mutateAsync({ params: { purpose }, body });
    // Saved and read again: the page shows the server's draft, unless more edits came since.
    setEdit((now) => (now === body ? null : now));
  };
  const writeRef = useRef(write);
  writeRef.current = write;
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (waiting.current) void writeRef.current(waiting.current).catch(() => {});
    },
    [],
  );
  return {
    edit,
    change: (patch: Partial<ProfileSpec>) => {
      if (!saved) return;
      const next = { ...(edit ?? saved), ...patch };
      setEdit(next);
      clearTimeout(timer.current);
      waiting.current = valid(next) ? next : null;
      if (waiting.current)
        timer.current = setTimeout(() => void write(next).catch(onFail), SAVE_MS);
    },
    /** Saves what is waiting now; refused when a number is missing or out of range. */
    flush: async (invalid: string) => {
      clearTimeout(timer.current);
      if (!edit) return;
      if (!valid(edit))
        throw new ApiCallError(400, { code: 'invalid', messageKey: 'invalid', message: invalid });
      await write(edit);
    },
  };
}

export function ProfilesDraft(page: PurposePage) {
  const { purpose, confirm, go } = page;
  const t = useT();
  const { api } = useAdmin();
  const who = useWho();
  const describe = useDescribeError();
  const writes = useProfileWrites(page);
  const params = { purpose };
  const answer = useRoute(
    api,
    getAiProfileDraft,
    { params },
    {
      refetchInterval: (q) =>
        q.state.data?.draft.replay?.status === 'running' ? REPLAY_POLL_MS : false,
    },
  );
  const [failed, setFailed] = useState<string | null>(null);
  const edits = useDraftEdits(purpose, answer.data && specOf(answer.data.draft.draft), (e) =>
    setFailed(describe(e)),
  );
  const compare = useAction(api, startAiProfileReplay, PROFILE_READS);
  const discard = useAction(api, discardAiProfileDraft, PROFILE_READS);
  const invalid = t('admin.ai.profiles.invalid');
  /** Runs a write; its error shows above the draft. */
  const attempt = async (write: () => Promise<unknown>) => {
    setFailed(null);
    try {
      await write();
    } catch (e) {
      setFailed(describe(e));
    }
  };

  if (!answer.data)
    return (
      <Page
        audit={false}
        actions={
          <BackButton label={t('admin.ai.profiles.backToHistory')} onBack={() => go('history')} />
        }
      >
        {answer.error ? (
          <ErrorState error={answer.error} onRetry={() => void answer.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  const draft = draftShown(answer.data.draft, edits.edit, who);
  return (
    <ProfileDraftView
      draft={draft}
      catalog={answer.data.catalog}
      instructionVersions={answer.data.instructionVersions}
      onCandidates={(candidates) => edits.change({ candidates })}
      onChoose={(choose) => edits.change({ choose })}
      onInstructions={(instructions) => edits.change({ instructions })}
      onLimits={(limits) => edits.change({ limits })}
      onCompare={() =>
        void attempt(async () => {
          await edits.flush(invalid);
          await compare.mutateAsync({ params });
          go('replay');
        })
      }
      onOpenComparison={() => go('replay')}
      onPublish={() => {
        setFailed(null);
        writes.publish(draft.draft, draft.published, () => edits.flush(invalid));
      }}
      onDiscard={() =>
        void attempt(async () => {
          await discard.mutateAsync({ params });
          go('history');
        })
      }
      onBack={() => go('history')}
      notice={
        failed ? (
          <Banner tone="error" onDismiss={() => setFailed(null)}>
            {failed}
          </Banner>
        ) : (
          confirm.notice
        )
      }
      overlay={confirm.dialog}
    />
  );
}
