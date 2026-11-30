import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { useFormat } from '../../hooks.ts';
import type { AssistantPlan } from './types.ts';

export function PlanProgress({ plan }: { plan: AssistantPlan }) {
  const t = useT();
  const f = useFormat();
  const { approvedBy, steps } = plan;
  if (!approvedBy) return null;
  const values = {
    name: approvedBy.name,
    date: f.dateTime(approvedBy.at),
    id: approvedBy.id,
    done: f.number(steps.filter((s) => s.state === 'done').length),
    total: f.number(steps.length),
  };
  const failed = steps.some((s) => s.state === 'failed' || s.state === 'refused');
  const open = steps.some((s) => s.state === 'waiting');
  if (plan.stoppedBy) return <StoppedProgress plan={plan} />;
  const state = failed
    ? 'stopped'
    : steps.every((s) => s.state === 'done')
      ? 'done'
      : open
        ? 'waiting'
        : 'running';
  const title = state === 'running' && approvedBy.self ? 'runningSelf' : state;
  const body =
    state === 'waiting'
      ? 'runningBody'
      : state === 'done' && approvedBy.self
        ? 'doneSelf'
        : `${state}Body`;
  return (
    <Banner
      tone={failed ? 'error' : state === 'done' ? 'success' : open ? 'attention' : 'info'}
      title={t(`admin.assistant.progress.${title}`, values)}
    >
      {t(`admin.assistant.progress.${body}`, values)}
    </Banner>
  );
}

function StoppedProgress({ plan }: { plan: AssistantPlan }) {
  const t = useT();
  const steps = plan.steps;
  const open = steps.some((s) => s.state === 'waiting');
  const running = steps.some((s) => s.state === 'running');
  const key = open ? 'stoppedWaiting' : running ? 'stopping' : 'personStopped';
  return (
    <Banner tone="attention" title={t(`admin.assistant.progress.${key}`)}>
      {t(`admin.assistant.progress.${key}Body`)}
    </Banner>
  );
}
