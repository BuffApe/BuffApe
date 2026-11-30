// A flag's decision: Resolved or Not a concern, with a note, asked first; once decided, who decided
// what, when, and their note. Part of the flag's page.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { Choice } from '../../components/Choice.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import { useFormat } from '../../hooks.ts';
import { caption, Quote } from './queue-parts.tsx';
import type { FlagDecision as Decision, FlagDetail } from './queue-types.ts';

/** The note's longest length, as the server takes it. */
export const NOTE_MAX = 2000;

export interface DecisionDraft {
  decision: Decision | null;
  note: string;
}

export interface FlagDecisionProps {
  flag: FlagDetail;
  draft: DecisionDraft;
  onDraft: (draft: DecisionDraft) => void;
  /** Ask before deciding (both a decision and a note are needed). */
  onDecide: () => void;
}

export function FlagDecisionPanel({ flag, draft, onDraft, onDecide }: FlagDecisionProps) {
  const t = useT();
  const f = useFormat();
  if (flag.decision) {
    return (
      <Panel title={t('admin.inbox.flag.decision')}>
        <span style={bodyText}>
          {t(`admin.inbox.flag.decided.${flag.decision}`, {
            name: flag.decidedBy ?? t('admin.inbox.assignee.someone'),
            date: f.dateTime(flag.decidedAt ?? flag.raisedAt),
          })}
        </span>
        {flag.note && <Quote>{flag.note}</Quote>}
      </Panel>
    );
  }
  const ready = Boolean(draft.decision) && draft.note.trim().length > 0;
  return (
    <Panel title={t('admin.inbox.flag.decision')}>
      <Choice
        label={t('admin.inbox.flag.decisionLabel')}
        value={draft.decision ?? ('' as Decision)}
        onChange={(decision) => onDraft({ ...draft, decision })}
        options={[
          {
            value: 'resolved',
            label: t('admin.inbox.decision.resolved'),
            help: t('admin.inbox.decision.resolvedHelp'),
          },
          {
            value: 'not_a_concern',
            label: t('admin.inbox.decision.not_a_concern'),
            help: t('admin.inbox.decision.notAConcernHelp'),
          },
        ]}
      />
      <TextArea
        label={t('admin.inbox.flag.note')}
        value={draft.note}
        maxLength={NOTE_MAX}
        onChange={(note) => onDraft({ ...draft, note })}
        help={t('admin.inbox.flag.noteHelp')}
      />
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}
      >
        <Button icon="circle-check" disabled={!ready} onClick={onDecide}>
          {t('admin.inbox.flag.decide')}
        </Button>
        {!ready && <span style={caption}>{t('admin.inbox.flag.needs')}</span>}
      </div>
    </Panel>
  );
}
