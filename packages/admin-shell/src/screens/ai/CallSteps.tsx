// A streamed call's steps in order: what each step wrote, and each tool it called with the
// input it gave and the result (or the error) it got back.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Icon } from '../../components/Icon.tsx';
import { JsonView } from '../../components/JsonView.tsx';
import { Panel } from '../../components/Panel.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { Section } from '../people/Section.tsx';
import { Payload } from './Payload.tsx';
import type { CallStep } from './types.ts';

type ToolCall = CallStep['toolCalls'][number];

/** One tool call; `divided` draws a line over it when something comes before it in the step. */
function ToolCallBlock({ call, divided }: { call: ToolCall; divided: boolean }) {
  const t = useT();
  const input = t('admin.ai.call.input');
  const result = t('admin.ai.call.toolResult');
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-2)',
        ...(divided
          ? {
              paddingBlockStart: 'var(--space-3)',
              borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
            }
          : {}),
      }}
    >
      <span
        style={{
          display: 'flex',
          gap: 'var(--space-2)',
          alignItems: 'center',
          color: 'var(--text-strong)',
        }}
      >
        <Icon name="wrench" size="var(--icon-sm)" />
        <span style={{ ...monoText, fontWeight: 'var(--weight-semibold)' }}>{call.tool}</span>
      </span>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))',
          gap: 'var(--space-3)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
          <span style={captionText}>{input}</span>
          <JsonView value={call.input} label={input} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
          <span style={captionText}>{result}</span>
          {call.error ? (
            <Banner tone="error" title={t('admin.ai.call.toolFailed')}>
              <span translate="no">{call.error}</span>
            </Banner>
          ) : (
            <Payload value={call.output} label={result} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Each step as a panel: its text, then its tool calls. */
export function CallSteps({ steps }: { steps: readonly CallStep[] }) {
  const t = useT();
  return (
    <Section title={t('admin.ai.call.steps', { count: steps.length })}>
      {steps.map((step, i) => (
        <Panel
          // biome-ignore lint/suspicious/noArrayIndexKey: steps never reorder
          key={i}
          title={t('admin.ai.call.step', { n: i + 1 })}
          action={
            <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
              {t('admin.ai.call.toolCalls', { count: step.toolCalls.length })}
            </span>
          }
        >
          {step.text && <Payload value={step.text} label={t('admin.ai.call.output')} />}
          {step.toolCalls.map((call, j) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a step's tool calls never reorder
            <ToolCallBlock key={j} call={call} divided={j > 0 || step.text !== ''} />
          ))}
        </Panel>
      ))}
    </Section>
  );
}
