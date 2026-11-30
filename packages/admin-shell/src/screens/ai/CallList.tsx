// Calls as a list, and a call's result with its marks: the pieces AI › Calls and a call share.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { Chip } from '../../components/Chip.tsx';
import { DataList } from '../../components/DataList.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import type { Tone } from '../../components/tone.ts';
import { useFormat } from '../../hooks.ts';
import type { AiStatus, CallRow } from './types.ts';

/** Each result's tone, the same on its badge and on a call's banner. */
export const STATUS_TONE: Record<
  AiStatus,
  Extract<Tone, 'success' | 'error' | 'attention' | 'neutral'>
> = {
  ok: 'success',
  error: 'error',
  timeout: 'error',
  check_failed: 'attention',
  killed: 'neutral',
  capped: 'attention',
  refused: 'attention',
  aborted: 'neutral',
};

/** How a call ended, and whether a fallback answered for it. */
export function CallResult({ call }: { call: Pick<CallRow, 'status' | 'fallbackUsed'> }) {
  const t = useT();
  return (
    <span style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
      <Badge tone={STATUS_TONE[call.status]}>{t(`admin.ai.statuses.${call.status}`)}</Badge>
      {call.fallbackUsed && (
        <Chip size="sm" tone="attention">
          {t('admin.ai.fallback')}
        </Chip>
      )}
    </span>
  );
}

/** A two-line cell: a code in the mono face, with a caption under it. */
function Stacked({ code, caption, mark }: { code: string; caption: string; mark?: boolean }) {
  const t = useT();
  return (
    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <span style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', minWidth: 0 }}>
        <span style={{ ...monoText, overflow: 'hidden', textOverflow: 'ellipsis' }}>{code}</span>
        {mark && (
          <Chip size="sm" tone="info">
            {t('admin.ai.streamed')}
          </Chip>
        )}
      </span>
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>{caption}</span>
    </span>
  );
}

export interface CallListProps {
  calls: readonly CallRow[];
  label: string;
  onOpen: (callId: string) => void;
  /** What to say when there are no calls. */
  empty: string;
}

/** Calls as a list: when, purpose (streamed or not), model, result, tokens, cost and time. */
export function CallList({ calls, label, onOpen, empty }: CallListProps) {
  const t = useT();
  const f = useFormat();
  return (
    <DataList
      label={label}
      dense
      cols={[
        { k: t('admin.ai.cols.when'), w: 'minmax(0,1.2fr)' },
        { k: t('admin.ai.cols.purpose'), w: 'minmax(0,1.5fr)' },
        { k: t('admin.ai.cols.model'), w: 'minmax(0,1.4fr)' },
        { k: t('admin.ai.cols.status'), w: 'minmax(0,1.3fr)' },
        { k: t('admin.ai.cols.tokens'), end: true },
        { k: t('admin.ai.cols.cost'), end: true, w: 'minmax(0,0.8fr)' },
        { k: t('admin.ai.cols.latency'), end: true, w: 'minmax(0,0.7fr)' },
      ]}
      rows={calls.map((c) => ({
        id: c.id,
        cells: [
          { v: f.dateTime(c.at), sort: c.at },
          {
            v: c.purpose,
            el: (
              <Stacked
                code={c.purpose}
                caption={t('admin.ai.profileVersion', { version: c.profileVersion })}
                mark={c.streamed}
              />
            ),
          },
          { v: `${c.provider} ${c.model}`, el: <Stacked code={c.model} caption={c.provider} /> },
          { v: c.status, el: <CallResult call={c} /> },
          {
            v: c.tokensIn + c.tokensOut,
            el: t('admin.ai.tokens', {
              input: f.number(c.tokensIn),
              output: f.number(c.tokensOut),
            }),
          },
          { v: f.microUsd(c.costMicroUsd), sort: c.costMicroUsd },
          { v: f.ms(c.latencyMs), sort: c.latencyMs },
        ],
      }))}
      onRow={(r) => onOpen(r.id)}
      empty={empty}
    />
  );
}

/** Calls in brief, for a narrow column: model and purpose, the result under them. A row opens one. */
export function CallBriefs({ calls, label, onOpen }: Omit<CallListProps, 'empty'>) {
  const t = useT();
  return (
    <DataList
      label={label}
      dense
      cols={[{ k: t('admin.ai.totals.calls') }]}
      rows={calls.map((c) => ({
        id: c.id,
        cells: [
          {
            v: c.model,
            el: (
              <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                <Stacked code={c.model} caption={c.purpose} />
                <CallResult call={c} />
              </span>
            ),
          },
        ],
      }))}
      onRow={(r) => onOpen(r.id)}
    />
  );
}
