// Admin › Assistant (items 4 and 5): an operator asks in plain words; an agent run,
// whose tools are the operator's own reachable actions, looks things up and drafts; its answer is
// a plan the operator edits and approves once. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { Loading } from '../../components/states.tsx';
import { bodyText } from '../../components/styles.ts';
import { Ask, type AskProps } from './Ask.tsx';
import { Audit } from './Audit.tsx';
import { Channels } from './Channels.tsx';
import { ApproveButton, type PlanHandlers, PlanPanel, useTotals } from './PlanPanel.tsx';
import { Reads } from './Reads.tsx';
import { RunBar } from './RunBar.tsx';
import type { AssistantData } from './types.ts';

export interface AssistantViewProps
  extends AssistantData,
    PlanHandlers,
    Pick<AskProps, 'draft' | 'onDraft' | 'onAsk' | 'onNew'> {
  /** Ask for a plan from the answer. */
  onPlan?: () => void;
  /** Approve the whole plan, once. */
  onApprove?: () => void;
  /** Throw the plan away. */
  onDiscard?: () => void;
  onStop?: () => void;
  /** A step being edited. */
  overlay?: ReactNode;
}

function Answer({
  text,
  onPlan,
  offer,
}: {
  text: string;
  onPlan?: (() => void) | undefined;
  offer: boolean;
}) {
  const t = useT();
  return (
    <Panel title={t('admin.assistant.answerTitle')}>
      <span style={{ ...bodyText, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>
        {text}
      </span>
      {offer && onPlan && (
        <div>
          <Button icon="list-checks" onClick={onPlan}>
            {t('admin.assistant.makePlan')}
          </Button>
        </div>
      )}
    </Panel>
  );
}

/** The bottom bar while a plan waits for its one approval. */
function PlanBar(props: Pick<AssistantViewProps, 'plan' | 'onApprove' | 'onDiscard'>) {
  const t = useT();
  const totals = useTotals(props.plan?.steps ?? []);
  if (!props.plan || props.plan.approvedBy || !props.onApprove) return undefined;
  return (
    <ActionBar
      secondary={
        <Button variant="ghost" onClick={props.onDiscard}>
          {t('admin.assistant.discard')}
        </Button>
      }
      status={t('admin.assistant.bar', { steps: totals.steps })}
      primary={
        <ApproveButton
          onApprove={props.onApprove}
          steps={props.plan.steps.some((s) => s.state === 'refused') ? 0 : totals.steps}
        />
      }
    />
  );
}

function assistantBar(props: AssistantViewProps) {
  if (props.stage === 'planned') return <PlanBar {...props} />;
  if (props.onStop && (props.stage === 'running' || props.stage === 'waiting'))
    return <RunBar {...props} />;
  return undefined;
}

export function AssistantView(props: AssistantViewProps) {
  const { stage, reads, channels, people, found, answer, plan, audit, overlay } = props;
  const t = useT();
  const planned =
    stage !== 'empty' && stage !== 'asking' && stage !== 'answered' && stage !== 'failed';
  return (
    <Page
      audit={false}
      title={t('admin.assistant.title')}
      crumbs={[t('admin.assistant.crumb'), t('admin.assistant.title')]}
      sub={t('admin.assistant.sub')}
      actionBar={assistantBar(props)}
    >
      <Ask {...props} />
      {stage === 'asking' && reads.length === 0 && (
        <Loading label={t('admin.assistant.lookingUp')} />
      )}
      {stage === 'failed' && (
        <Banner tone="error" title={t('admin.assistant.askFailed')}>
          {t('admin.assistant.askFailedBody')}
        </Banner>
      )}
      <Reads reads={reads} folded={stage !== 'asking'} />
      {answer && !plan && (
        <Answer text={answer} onPlan={props.onPlan} offer={stage === 'answered'} />
      )}
      {stage === 'answered' && found !== undefined && (
        <Channels channels={channels} people={people} found={found} />
      )}
      {stage === 'done' && <Audit lines={audit} />}
      {plan && planned && <PlanPanel plan={plan} {...props} />}
      {planned && stage !== 'done' && <Audit lines={audit} />}
      {overlay}
    </Page>
  );
}
