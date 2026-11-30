// The merge queue after 1.0: green changes merge in batches, one batch at a time, each tested on
// top of Main; a change whose branch Main has moved past catches up first, showing what moved.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { D, Mono, muted, Row, Stack, small, useTx } from './parts.tsx';
import { Steps } from './Steps.tsx';
import type { Queue as QueueData } from './types.ts';

type Behind = QueueData['behind'];

/** A change whose branch main has moved past: what moved, and Catch up. */
function BehindDetail({
  behind,
  onAction,
}: { behind: Behind } & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  if (behind.caughtUp) {
    return <span>{tx('studio.later.queue.merged', { branch: behind.branch })}</span>;
  }
  return (
    <Stack gap="var(--space-2)">
      <span>
        {tx('studio.later.queue.since', { since: behind.since }, { count: behind.moved.length })}
      </span>
      <ul style={{ margin: 0, paddingInlineStart: 'var(--space-5)' }}>
        {behind.moved.map((m) => (
          <li key={m.id} style={small}>
            <Mono>{m.id}</Mono> <D>{m.what}</D>
          </li>
        ))}
      </ul>
      <Row>
        <Button
          onClick={() => onAction?.('queue.catchUp')}
          disabled={!onAction}
          variant="secondary"
          size="sm"
          icon="git-merge"
        >
          {t('studio.later.queue.catchUp')}
        </Button>
      </Row>
    </Stack>
  );
}

function BatchDetail({ batch }: { batch: QueueData['batch'] }) {
  const t = useT();
  if (batch.merged) return <>{t('studio.later.queue.mergedLine')}</>;
  return (
    <>
      {t('studio.later.queue.testing')} <Mono>{`ape change ${batch.ids.join(' ')} --check`}</Mono>.{' '}
      {t('studio.later.queue.ifFails')}
    </>
  );
}

export function Queue({ q, onAction }: { q: QueueData } & { onAction?: (action: string) => void }) {
  const t = useT();
  const tx = useTx();
  const { batch, behind } = q;
  const key = batch.merged ? 'studio.later.queue.batchMerged' : 'studio.later.queue.batch';
  const behindKey = behind.caughtUp ? 'studio.later.queue.caughtUp' : 'studio.later.queue.behind';
  return (
    <Panel title={t('studio.later.queue.title')}>
      <p style={muted}>{t('studio.later.queue.lead')}</p>
      <Steps
        items={[
          {
            state: batch.merged ? 'done' : 'now',
            title: tx(key, { ids: batch.ids.join(' · ') }, { n: batch.n }),
            detail: <BatchDetail batch={batch} />,
          },
          {
            state: 'next',
            title: tx(behindKey, { id: behind.id, name: behind.name }),
            detail: <BehindDetail onAction={onAction} behind={behind} />,
          },
        ]}
      />
    </Panel>
  );
}
