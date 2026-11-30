// The set review views for prototype scenes: a generated set with its QA report, with the note
// sheet open for one item, and asking before a set with flagged items is approved. Development
// only: exported through `@buffcore/admin-shell/prototype`.
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { useSetConfirms } from './confirms.ts';
import { SendBackSheet } from './SendBackSheet.tsx';
import { SetReviewView, type SetReviewViewProps } from './SetReviewView.tsx';

export { SetReviewView };

/** In a scene, the dialogs' buttons do nothing. */
const noop = () => {};

/** Set review with "Send back" open for the item `sendBack` names (its key). */
export function SetReviewSendingBackItem({
  sendBack,
  ...page
}: SetReviewViewProps & { sendBack: string }) {
  return (
    <SetReviewView
      {...page}
      overlay={<SendBackSheet item={sendBack} onCancel={noop} onSubmit={noop} />}
    />
  );
}

/** Set review asking before it approves and publishes the set, flagged items named. */
export function SetReviewApproving(page: SetReviewViewProps) {
  const words = useSetConfirms(page.set, page.versions, page.kinds).publish();
  return (
    <SetReviewView
      {...page}
      overlay={
        <ConfirmDialog
          title={words.title}
          changes={words.changes}
          ok={words.ok}
          {...(words.undo ? { undo: words.undo } : {})}
          onOk={noop}
          onCancel={noop}
        />
      }
    />
  );
}
