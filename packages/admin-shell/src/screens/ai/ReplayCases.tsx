// A replay comparison's cases side by side: the input, then each side's answer with its checks,
// model, cost and time. Inputs and answers are data, shown as written. A view.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { Chip } from '../../components/Chip.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Loading } from '../../components/states.tsx';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { STATUS_TONE } from './CallList.tsx';
import { Stack } from './ProfileBits.tsx';
import type { ReplayAnswer, ReplayCase } from './profile-types.ts';

/** An input's fields, one per line: the name over the value. Data, shown as written. */
function Input({ value }: { value: unknown }) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return <Data value={value} />;
  }
  return (
    <Stack>
      {Object.entries(value).map(([k, v]) => (
        <span key={k} translate="no" style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ ...captionText, fontFamily: 'var(--font-mono)' }}>{k}</span>
          <Data value={v} />
        </span>
      ))}
    </Stack>
  );
}

/** Text as written, or JSON in a line. */
function Data({ value }: { value: unknown }) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return (
    <span
      translate="no"
      style={{
        ...(typeof value === 'string' ? bodyText : monoText),
        color: 'var(--text-strong)',
        overflowWrap: 'anywhere',
      }}
    >
      {text}
    </span>
  );
}

/** One side's answer; none yet while the comparison runs, or none at all once it is done. */
function Answer({ answer, done }: { answer: ReplayAnswer | null; done: boolean }) {
  const t = useT();
  const f = useFormat();
  if (!answer && done)
    return (
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        {t('admin.ai.profiles.replay.noAnswer')}
      </span>
    );
  if (!answer) return <Loading label={t('admin.ai.profiles.replay.waiting')} />;
  const failed = answer.checks.filter((c) => !c.passed);
  return (
    <Stack>
      {answer.status === 'ok' || answer.status === 'check_failed' ? (
        <Data value={answer.output} />
      ) : (
        <span>
          <Badge tone={STATUS_TONE[answer.status]}>{t(`admin.ai.statuses.${answer.status}`)}</Badge>
        </span>
      )}
      <span style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
        {answer.checks.length > 0 && failed.length === 0 && (
          <Chip size="sm" tone="success" icon="circle-check">
            {t('admin.ai.profiles.replay.allPassed')}
          </Chip>
        )}
        {failed.map((c) => (
          <Chip key={c.check} size="sm" tone="attention" icon="triangle-alert">
            {/* The check's name is the product's code, shown as written. */}
            <span translate="no">{c.check}</span>
          </Chip>
        ))}
        {answer.fromLog && (
          <Chip size="sm" tone="neutral">
            {t('admin.ai.profiles.replay.fromLog')}
          </Chip>
        )}
      </span>
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        <span translate="no">{answer.model}</span>
        {' · '}
        {f.microUsd(answer.costMicroUsd)}
        {' · '}
        {f.ms(answer.latencyMs)}
      </span>
    </Stack>
  );
}

export function ReplayCases({
  cases,
  published,
  draft,
  done = false,
}: {
  cases: readonly ReplayCase[];
  /** The two versions' numbers, for the column headings. */
  published: number;
  draft: number;
  /** The comparison is over: a missing answer won't come. */
  done?: boolean;
}) {
  const t = useT();
  return (
    <DataList
      label={t('admin.ai.profiles.replay.casesLabel')}
      cols={[
        { k: t('admin.ai.call.input'), w: 'minmax(0,1fr)' },
        {
          k: t('admin.ai.profiles.replay.side.published', { version: published }),
          w: 'minmax(0,1.2fr)',
        },
        { k: t('admin.ai.profiles.replay.side.draft', { version: draft }), w: 'minmax(0,1.2fr)' },
      ]}
      rows={cases.map((c) => ({
        id: c.id,
        cells: [
          { el: <Input value={c.input} /> },
          { el: <Answer answer={c.published} done={done} /> },
          { el: <Answer answer={c.draft} done={done} /> },
        ],
      }))}
    />
  );
}
