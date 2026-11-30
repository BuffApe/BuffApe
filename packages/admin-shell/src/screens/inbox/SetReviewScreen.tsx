// Set review, read from the API: the set, each version beside what is live, and the four writes.
// A generated set adds its QA report and sending one item back; while an item regenerates the set
// waits in `qa` and is read again until it is back.
import { type ContentSetDetail, getContentSet } from '@buffcore/contracts/content';
import type { InboxItem } from '@buffcore/contracts/inbox';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { type AdminContextValue, useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { PreviewFrame } from '../../components/PreviewFrame.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { RUNS_PATH } from '../content/navigate.ts';
import { RUN_POLL_MS } from '../content/RunsMap.ts';
import { useOpen } from '../people/navigate.ts';
import { BackButton } from './BackButton.tsx';
import { useSetConfirms } from './confirms.ts';
import { SendBackSheet } from './SendBackSheet.tsx';
import { useSendBackItem, useSetReviewQa } from './SetReviewQa.ts';
import { SetReviewView } from './SetReviewView.tsx';
import type { SetVersion } from './types.ts';
import { useAssign } from './useAssign.ts';
import { useNames } from './useNames.ts';
import { useSetActions } from './useSetActions.ts';
import { useVersionContents } from './useVersionContents.tsx';

export interface SetReviewScreenProps {
  /** The review item in the inbox. */
  item: InboxItem;
  /** The content set it is about. */
  setId: string;
  onBack: () => void;
}

export function SetReviewScreen({ item, setId, onBack }: SetReviewScreenProps) {
  const { api, me, contentKinds } = useAdmin();
  const set = useRoute(
    api,
    getContentSet,
    { params: { setId } },
    { refetchInterval: (q) => (q.state.data?.state === 'qa' ? RUN_POLL_MS : false) },
  );
  if (!set.data)
    return (
      <Page audit={false} title={item.subject} actions={<BackButton onBack={onBack} />}>
        {set.error ? (
          <ErrorState error={set.error} onRetry={() => void set.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  return (
    <Review item={item} set={set.data} kinds={contentKinds} meId={me.user.id} onBack={onBack} />
  );
}

/** Once the set has loaded: its versions' content, and what the buttons do. */
function Review({
  item,
  set,
  kinds,
  meId,
  onBack,
}: {
  item: InboxItem;
  set: ContentSetDetail;
  kinds: AdminContextValue['contentKinds'];
  meId: string;
  onBack: () => void;
}) {
  const { api, appUrl } = useAdmin();
  const names = useNames();
  const confirm = useConfirm(useDescribeError());
  const qa = useSetReviewQa(set.id, set.state);
  const versions = qa.withQa(useVersionContents(api, set));
  const assign = useAssign(confirm, names);
  const act = useSetActions(confirm, set, versions, kinds);
  const sendBackItem = useSendBackItem(confirm, useSetConfirms(set, versions, kinds));
  const open = useOpen();
  const [sendingBack, setSendingBack] = useState(false);
  const [sendingItem, setSendingItem] = useState<SetVersion | null>(null);
  // The app shows what its people will see.
  const inApp = Boolean(appUrl);
  return (
    <SetReviewView
      item={item}
      set={set}
      versions={versions}
      kinds={kinds}
      meId={meId}
      names={names}
      onBack={onBack}
      onAssign={(assigneeId) => assign(item, assigneeId)}
      onRemove={act.remove}
      onSendBack={() => setSendingBack(true)}
      onPublish={act.publish}
      onRollBack={act.rollBack}
      report={qa.report}
      onOpenRun={(run) => open(RUNS_PATH, { run })}
      {...(qa.report ? { onSendBackItem: setSendingItem } : {})}
      {...(inApp ? { preview: <PreviewFrame key={previewKey(set)} setId={set.id} /> } : {})}
      notice={confirm.notice}
      overlay={
        <>
          {sendingBack && (
            <SendBackSheet
              onCancel={() => setSendingBack(false)}
              onSubmit={(note) => {
                setSendingBack(false);
                act.sendBack(note);
              }}
            />
          )}
          {sendingItem && (
            <SendBackSheet
              item={sendingItem.key}
              onCancel={() => setSendingItem(null)}
              onSubmit={(note) => {
                setSendingItem(null);
                sendBackItem(sendingItem, note);
              }}
            />
          )}
          {confirm.dialog}
        </>
      }
    />
  );
}

/**
 * The preview opens again when the set changes (published, rolled back, sent back, an item
 * removed), so it shows what the app shows now, not what it showed when the review opened.
 */
const previewKey = (set: ContentSetDetail) => `${set.state}:${set.versions.length}`;
