// Beside a call: its time, tokens and cost, then the facts of how it ran and where it came from.
import { useT } from '@buffcore/i18n/react';
import { Chip } from '../../components/Chip.tsx';
import { CopyButton } from '../../components/CopyButton.tsx';
import { KV } from '../../components/KV.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { CallResult } from './CallList.tsx';
import type { AiCallDetail } from './types.ts';

/** An ID in the mono face, with a button that copies it. */
function Id({ value }: { value: string }) {
  const t = useT();
  return (
    <span
      style={{
        display: 'inline-flex',
        gap: 'var(--space-2)',
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <span style={monoText}>{value}</span>
      <CopyButton
        text={value}
        label={t('admin.common.copy')}
        copiedLabel={t('admin.common.copied')}
      />
    </span>
  );
}

const code = (value: string) => <span style={monoText}>{value}</span>;

export function CallFacts({ call }: { call: AiCallDetail }) {
  const t = useT();
  const f = useFormat();
  const none = t('admin.common.none');
  const refs = Object.entries(call.refs);
  return (
    <>
      <Metrics
        label={t('admin.ai.call.numbers')}
        items={[
          { label: t('admin.ai.cols.latency'), value: f.ms(call.latencyMs) },
          {
            label: t('admin.ai.totals.tokens'),
            value: f.number(call.tokensIn + call.tokensOut),
            detail: t('admin.ai.tokens', {
              input: f.number(call.tokensIn),
              output: f.number(call.tokensOut),
            }),
          },
          { label: t('admin.ai.cols.cost'), value: f.microUsd(call.costMicroUsd) },
        ]}
      />
      <section aria-label={t('admin.ai.call.facts')}>
        <KV
          items={[
            [
              t('admin.ai.cols.status'),
              <span key="r" style={{ display: 'flex', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                <CallResult call={call} />
                {call.streamed && (
                  <Chip size="sm" tone="info">
                    {t('admin.ai.streamed')}
                  </Chip>
                )}
              </span>,
            ],
            [t('admin.ai.cols.when'), f.dateTime(call.at)],
            [t('admin.ai.call.class'), code(call.class)],
            [
              t('admin.ai.call.profile'),
              t('admin.ai.call.version', { version: call.profileVersion }),
            ],
            [t('admin.ai.call.runtime'), code(call.runtime)],
            [t('admin.ai.call.provider'), code(call.provider)],
            [t('admin.ai.cols.model'), code(call.model)],
            [t('admin.ai.call.language'), f.language(call.locale)],
            [
              t('admin.ai.call.references'),
              refs.length === 0 ? (
                none
              ) : (
                // Keys and values are the product's data, as written.
                <span
                  key="refs"
                  translate="no"
                  style={{ display: 'flex', flexDirection: 'column' }}
                >
                  {refs.map(([k, v]) => (
                    <span key={k} style={monoText}>
                      {k}: {v}
                    </span>
                  ))}
                </span>
              ),
            ],
            [
              t('admin.ai.call.requestId'),
              call.requestId ? <Id key="q" value={call.requestId} /> : none,
            ],
            [t('admin.ai.call.id'), <Id key="c" value={call.id} />],
          ]}
        />
      </section>
    </>
  );
}
