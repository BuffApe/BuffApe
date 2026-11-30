// One flag, read from the inbox (an audited read): the product's panel in its slot
// (`createAdmin({ inboxKinds: { flag: { Panel } } })`), or what was reported for a flag a report
// raised; the decision, with a note, asked first; assigning it.
import { decideInboxFlag, getInboxItem, listInbox } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Panel } from '../../components/Panel.tsx';
import { useDescribeError } from '../../components/states.tsx';
import { bodyText } from '../../components/styles.ts';
import { AssignControl } from './AssignControl.tsx';
import type { DecisionDraft } from './FlagDecision.tsx';
import { FlagView } from './FlagView.tsx';
import { useQueueConfirms } from './queue-confirms.ts';
import { ItemLoader, type OpenedItem } from './queue-item.tsx';
import { useAccountNames, useLookup, useProfileNames } from './queue-lookup.ts';
import { flagDetail } from './queue-map.ts';
import { useAssign } from './useAssign.ts';
import { useNames } from './useNames.ts';

/** What the person reported, for a flag a report raised and a product with no panel for it. */
function ReportedText({ text }: { text: string }) {
  const t = useT();
  return (
    <Panel title={t('admin.inbox.report.text')}>
      <p style={{ ...bodyText, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {text}
      </p>
    </Panel>
  );
}

export function FlagPage({ item, onBack }: { item: OpenedItem; onBack: () => void }) {
  const { api, me, inboxKinds } = useAdmin();
  const account = useAccountNames(item.accountId);
  const lookup = useLookup({
    profiles: useProfileNames([item.accountId]),
    account: { id: item.accountId, ...account },
  });
  const names = useNames();
  const confirm = useConfirm(useDescribeError());
  const assign = useAssign(confirm, names);
  const confirms = useQueueConfirms();
  const decide = useAction(api, decideInboxFlag, [getInboxItem.path, listInbox.path]);
  const [draft, setDraft] = useState<DecisionDraft>({ decision: null, note: '' });
  const flag = flagDetail(item, lookup);
  const ProductPanel = inboxKinds[item.kind]?.Panel;
  const panel = ProductPanel ? (
    <ProductPanel item={item} />
  ) : item.report ? (
    <ReportedText text={item.report.text} />
  ) : undefined;
  return (
    <FlagView
      flag={flag}
      panel={panel}
      draft={draft}
      onDraft={setDraft}
      onDecide={() => {
        const { decision } = draft;
        const note = draft.note.trim();
        if (!decision || !note) return;
        confirm.ask({
          ...confirms.decide(flag, decision),
          run: () => decide.mutateAsync({ params: { itemId: item.id }, body: { decision, note } }),
        });
      }}
      onBack={onBack}
      actions={
        <AssignControl
          item={item}
          meId={me.user.id}
          names={names}
          onAssign={(id) => assign(item, id)}
        />
      }
      notice={confirm.notice}
      overlay={confirm.dialog}
    />
  );
}

export function FlagLoader({ itemId, onBack }: { itemId: string; onBack: () => void }) {
  return (
    <ItemLoader itemId={itemId} onBack={onBack}>
      {(item) => <FlagPage item={item} onBack={onBack} />}
    </ItemLoader>
  );
}
