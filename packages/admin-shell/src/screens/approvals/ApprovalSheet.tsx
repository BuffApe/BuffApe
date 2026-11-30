// One held call, opened: who asked and through which door, what it does, its input in words, the
// rule that held it and who may approve; then decline, edit (when the rule allows) or approve.
// Approved, it runs as the person who asked, and the audit log names the approver beside them.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { KV } from '../../components/KV.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import { TextField } from '../../components/TextField.tsx';
import { useFormat } from '../../hooks.ts';
import { useRuleWords } from '../rules/words.ts';
import { useDoorText } from './ApprovalsView.tsx';
import type { ApprovalRow, ApprovalsData } from './types.ts';

export interface ApprovalSheetProps extends Pick<ApprovalsData, 'roles'> {
  row: ApprovalRow;
  /** The input being edited, by field key; null while it isn't. */
  editing: Readonly<Record<string, string>> | null;
  onEdit: () => void;
  onValue: (key: string, value: string) => void;
  onApprove: () => void;
  onDecline: () => void;
  onClose: () => void;
  evidence?: ReactNode;
  decisionNote?: string;
  onDecisionNote?: (value: string) => void;
}

const heading = { ...bodyText, color: 'var(--text-strong)', fontWeight: 'var(--weight-semibold)' };
const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const list = { margin: 0, paddingInlineStart: 'var(--space-5)', ...bodyText } as const;

function Decided({ row }: { row: ApprovalRow }) {
  const t = useT();
  const f = useFormat();
  const { decided } = row;
  if (!decided) return null;
  const values = { by: decided.by, date: f.dateTime(decided.at), name: row.caller.name };
  const declined = decided.resolution === 'declined';
  return (
    <Banner
      tone={declined ? 'neutral' : 'success'}
      title={t(`admin.approvals.${decided.resolution}.title`, values)}
    >
      {t(declined ? 'admin.approvals.declined.body' : 'admin.approvals.ranAs', values)}
      {decided.decisionNote && (
        <div style={{ marginBlockStart: 'var(--space-2)', overflowWrap: 'anywhere' }}>
          <strong>{t('admin.approvals.reason')}</strong>
          <div style={{ whiteSpace: 'pre-wrap' }}>{decided.decisionNote}</div>
        </div>
      )}
    </Banner>
  );
}

function Input({ row, editing, onValue }: Pick<ApprovalSheetProps, 'row' | 'editing' | 'onValue'>) {
  const t = useT();
  if (!editing) return <KV items={row.fields.map((x) => [x.label, x.value] as const)} />;
  return (
    <>
      {row.fields.map((x) =>
        x.long ? (
          <TextArea
            key={x.key}
            label={x.label}
            value={editing[x.key] ?? x.value}
            onChange={(v) => onValue(x.key, v)}
          />
        ) : (
          <TextField
            key={x.key}
            label={x.label}
            value={editing[x.key] ?? x.value}
            onChange={(v) => onValue(x.key, v)}
          />
        ),
      )}
      <span style={caption}>{t('admin.approvals.editHelp')}</span>
    </>
  );
}

function Footer({ row, editing, onEdit, onApprove, onDecline, onClose }: ApprovalSheetProps) {
  const t = useT();
  if (row.decided)
    return (
      <Button variant="ghost" onClick={onClose}>
        {t('admin.common.close')}
      </Button>
    );
  return (
    <>
      <Button variant="secondary" onClick={onDecline}>
        {t('admin.approvals.decline')}
      </Button>
      {row.rule.edit && !editing && (
        <Button variant="secondary" icon="pencil" onClick={onEdit}>
          {t('admin.approvals.edit')}
        </Button>
      )}
      <Button icon="check" onClick={onApprove}>
        {t(editing ? 'admin.approvals.approveEdited' : 'admin.approvals.approve')}
      </Button>
    </>
  );
}

function Facts({ row }: { row: ApprovalRow }) {
  const t = useT();
  const f = useFormat();
  const door = useDoorText();
  return (
    <KV
      items={[
        [t('admin.approvals.facts.who'), row.caller.name],
        [t('admin.approvals.facts.door'), door(row.caller)],
        [t('admin.approvals.facts.when'), f.dateTime(row.askedAt)],
        [
          t('admin.approvals.facts.ref'),
          <span key="ref" translate="no">
            {row.displayId}
          </span>,
        ],
      ]}
    />
  );
}

export function ApprovalSheet(props: ApprovalSheetProps) {
  const { row, roles, evidence, decisionNote, onDecisionNote, onClose } = props;
  const t = useT();
  const words = useRuleWords({ fields: row.ruleFields, roles });
  const open = !row.decided;
  return (
    <Sheet title={row.action} onClose={onClose} footer={<Footer {...props} />}>
      <Decided row={row} />
      <Facts row={row} />
      <span style={heading}>{t('admin.approvals.does')}</span>
      <ul style={list}>
        {row.effects.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {evidence}
      <span style={heading}>{t('admin.approvals.input')}</span>
      <Input {...props} />
      <span style={heading}>{t('admin.approvals.why')}</span>
      <span style={bodyText}>{words.sentence(row.rule)}</span>
      {open && (
        <Banner tone="info" icon="user">
          {t('admin.approvals.runsAs', { name: row.caller.name })}
        </Banner>
      )}
      {open && onDecisionNote && (
        <Reason decisionNote={decisionNote} onDecisionNote={onDecisionNote} />
      )}
    </Sheet>
  );
}

function Reason({
  decisionNote,
  onDecisionNote,
}: Pick<ApprovalSheetProps, 'decisionNote' | 'onDecisionNote'>) {
  const t = useT();
  const f = useFormat();
  return (
    <TextArea
      label={t('admin.approvals.reason')}
      help={t('admin.approvals.reasonHelp', { limit: f.number(1000) })}
      value={decisionNote ?? ''}
      onChange={onDecisionNote}
      maxLength={1000}
    />
  );
}
