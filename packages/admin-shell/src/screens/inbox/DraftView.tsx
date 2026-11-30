// One AI draft: what it would do, who asked and the playbook rule it cites, its input (editable
// under the Draft dial), and Approve, Edit and send, or Reject, each asked first. The action runs
// as the person who approves it. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Button } from '../../components/Button.tsx';
import { Page } from '../../components/Page.tsx';
import { BackButton } from './BackButton.tsx';
import { DraftFacts, DraftInput, DraftRule } from './DraftParts.tsx';
import { useCallerText } from './DraftsView.tsx';
import type { DraftDetail } from './queue-types.ts';

export interface DraftViewProps {
  draft: DraftDetail;
  /** The input as the person has it now, by field key (starts as the draft's values). */
  values: Readonly<Record<string, string>>;
  onValue: (key: string, value: string) => void;
  /** Ask before running it: as drafted, or with the person's edits. */
  onApprove: () => void;
  onReject: () => void;
  onBack: () => void;
  notice?: ReactNode;
  overlay?: ReactNode;
}

/** The fields the person changed. */
export const editedFields = (draft: DraftDetail, values: Readonly<Record<string, string>>) =>
  draft.fields.filter((x) => x.editable && (values[x.key] ?? x.value) !== x.value);

export function DraftView(props: DraftViewProps) {
  const { draft, values, onValue, onApprove, onReject, onBack, notice, overlay } = props;
  const t = useT();
  const caller = useCallerText();
  const open = !draft.resolution;
  const edited = editedFields(draft, values).length > 0;
  return (
    <Page
      audit={draft.audited}
      title={draft.action}
      sub={t(open ? 'admin.inbox.draft.subOpen' : 'admin.inbox.draft.subClosed', {
        caller: caller(draft.caller),
      })}
      actions={<BackButton onBack={onBack} />}
      actionBar={
        open ? (
          <ActionBar
            secondary={
              <Button variant="secondary" onClick={onReject}>
                {t('admin.inbox.draft.reject')}
              </Button>
            }
            status={edited ? t('admin.inbox.draft.edited') : undefined}
            primary={
              <Button icon={edited ? 'pencil' : 'check'} onClick={onApprove}>
                {t(edited ? 'admin.inbox.draft.send' : 'admin.inbox.draft.approve')}
              </Button>
            }
          />
        ) : undefined
      }
    >
      {notice}
      <DraftFacts draft={draft} />
      {draft.rule && <DraftRule rule={draft.rule} />}
      <DraftInput
        draft={draft}
        values={values}
        onValue={onValue}
        editable={open && draft.dial === 'draft'}
      />
      {overlay}
    </Page>
  );
}
