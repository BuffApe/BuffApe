// A draft's page in parts: its facts, the playbook rule it cites, and its input (the editable
// fields under the Draft dial while it waits).
import { useT } from '@buffcore/i18n/react';
import { KV } from '../../components/KV.tsx';
import { Panel } from '../../components/Panel.tsx';
import { monoText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import { TextField } from '../../components/TextField.tsx';
import { useFormat } from '../../hooks.ts';
import { DialBadge, useCallerText } from './DraftsView.tsx';
import { caption, EndedBadge, Quote } from './queue-parts.tsx';
import type { DraftDetail } from './queue-types.ts';

export function DraftFacts({ draft }: { draft: DraftDetail }) {
  const t = useT();
  const f = useFormat();
  const caller = useCallerText();
  const ended =
    draft.resolvedAt &&
    ([
      t('admin.inbox.cols.ended'),
      t('admin.inbox.draft.endedBy', {
        name: draft.resolvedBy ?? t('admin.inbox.assignee.someone'),
        date: f.dateTime(draft.resolvedAt),
      }),
    ] as const);
  return (
    <Panel>
      <KV
        cols={2}
        items={[
          [
            t('admin.inbox.field.displayId'),
            <span key="id" style={monoText}>
              {draft.displayId}
            </span>,
          ],
          [t('admin.inbox.cols.dial'), <DialBadge key="dial" dial={draft.dial} />],
          [t('admin.inbox.cols.askedBy'), caller(draft.caller)],
          [t('admin.inbox.cols.asked'), f.dateTime(draft.askedAt)],
          [t('admin.inbox.field.status'), <EndedBadge key="st" ended={draft.resolution} />],
          ...(ended ? [ended] : []),
        ]}
      />
    </Panel>
  );
}

export function DraftRule({ rule }: { rule: NonNullable<DraftDetail['rule']> }) {
  const t = useT();
  return (
    <Panel title={t('admin.inbox.draft.rule', { playbook: rule.playbook })}>
      <Quote>{rule.text}</Quote>
    </Panel>
  );
}

export interface DraftInputProps {
  draft: DraftDetail;
  values: Readonly<Record<string, string>>;
  onValue: (key: string, value: string) => void;
  /** The person may change the editable fields (Draft dial, still waiting). */
  editable: boolean;
}

export function DraftInput({ draft, values, onValue, editable }: DraftInputProps) {
  const t = useT();
  const value = (key: string, drafted: string) => values[key] ?? drafted;
  const fixed = draft.fields.filter((x) => !(editable && x.editable));
  const open = editable ? draft.fields.filter((x) => x.editable) : [];
  return (
    <Panel title={t('admin.inbox.draft.input')}>
      {editable && <span style={caption}>{t('admin.inbox.draft.editHelp')}</span>}
      {fixed.length > 0 && (
        <KV items={fixed.map((x) => [x.label, value(x.key, x.value)] as const)} />
      )}
      {open.map((x) =>
        x.long ? (
          <TextArea
            key={x.key}
            label={x.label}
            rows={8}
            value={value(x.key, x.value)}
            onChange={(v) => onValue(x.key, v)}
          />
        ) : (
          <TextField
            key={x.key}
            label={x.label}
            value={value(x.key, x.value)}
            onChange={(v) => onValue(x.key, v)}
          />
        ),
      )}
    </Panel>
  );
}
