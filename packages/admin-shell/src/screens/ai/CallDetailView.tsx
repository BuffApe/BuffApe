// One AI call: why it ended as it did, what went in, a streamed call's steps and tool calls, and
// what came out; beside it, its numbers, its facts, the product's checks and the other calls of its
// request. Opening a call whose class carries personal data is a sensitive read, and the page says
// it's recorded. A view: props in, UI out. Products show it too (a tutoring app's Lesson Studio opens a
// turn's call).
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { monoText } from '../../components/styles.ts';
import { BackButton } from '../content/labels.tsx';
import { Section } from '../people/Section.tsx';
import { CallChecks } from './CallChecks.tsx';
import { CallFacts } from './CallFacts.tsx';
import { CallBriefs, STATUS_TONE } from './CallList.tsx';
import { CallSteps } from './CallSteps.tsx';
import { Payload } from './Payload.tsx';
import type { AiCallDetail, CallRow } from './types.ts';

export interface CallDetailViewProps {
  call: AiCallDetail;
  /** The call's class carries personal data: opening it is recorded, and the page says so. */
  audited: boolean;
  /** The other calls with the same request ID, e.g. the fallback profile's attempt. */
  sameRequest: readonly CallRow[];
  onOpen: (callId: string) => void;
  /** Back to where the operator came from. */
  onBack?: () => void;
}

/** Why the call didn't end well, and what answered in its place. Nothing for a call that did. */
function Outcome({ call, sameRequest }: Pick<CallDetailViewProps, 'call' | 'sameRequest'>) {
  const t = useT();
  if (call.status === 'ok' && !call.fallbackUsed) return null;
  // A later attempt of the same purpose in this request is the profile's fallback model.
  const retried = sameRequest.some((c) => c.purpose === call.purpose && c.at >= call.at);
  const answered =
    call.status === 'aborted'
      ? null
      : !call.fallbackUsed
        ? t('admin.ai.call.noFallback')
        : retried
          ? t('admin.ai.call.fallbackProfile')
          : t('admin.ai.call.fallback');
  return (
    <Banner
      tone={STATUS_TONE[call.status]}
      {...(call.status === 'killed' ? { icon: 'power' as const } : {})}
      title={t(`admin.ai.statuses.${call.status}`)}
    >
      <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
        <span>{t(`admin.ai.call.why.${call.status}`, { purpose: call.purpose })}</span>
        {call.error && (
          <span translate="no" style={monoText}>
            {call.error}
          </span>
        )}
        {answered && <span>{answered}</span>}
      </span>
    </Banner>
  );
}

export function CallDetailView({
  call,
  audited,
  sameRequest,
  onOpen,
  onBack,
}: CallDetailViewProps) {
  const t = useT();
  const margin = (
    <>
      <CallFacts call={call} />
      <CallChecks checks={call.checks} />
      {sameRequest.length > 0 && (
        <Section title={t('admin.ai.call.sameRequest')}>
          <CallBriefs
            calls={sameRequest}
            label={t('admin.ai.call.sameRequestLabel')}
            onOpen={onOpen}
          />
        </Section>
      )}
    </>
  );
  return (
    <Page
      audit={audited}
      title={<span style={{ fontFamily: 'var(--font-mono)' }}>{call.purpose}</span>}
      {...(onBack
        ? { actions: <BackButton label={t('admin.ai.call.back')} onBack={onBack} /> }
        : {})}
      margin={margin}
    >
      <Outcome call={call} sameRequest={sameRequest} />
      <Panel title={t('admin.ai.call.input')}>
        <Payload value={call.input} label={t('admin.ai.call.input')} />
      </Panel>
      {call.steps && call.steps.length > 0 && <CallSteps steps={call.steps} />}
      <Panel title={t('admin.ai.call.output')}>
        <Payload value={call.output} label={t('admin.ai.call.output')} />
      </Panel>
    </Page>
  );
}
