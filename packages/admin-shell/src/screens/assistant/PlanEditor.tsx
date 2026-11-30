import { StepEditSheet } from './StepEditSheet.tsx';
import type { usePlan } from './use-plan.ts';

type Plans = ReturnType<typeof usePlan>;

/** HTML's local time input uses local calendar parts; the request sends an ISO instant. */
const localTime = (iso: string) => {
  if (iso === 'now') return '';
  const parts = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}`;
};

export function PlanEditor({ plans }: { plans: Plans }) {
  const { editing, setEditing } = plans;
  if (!editing) return null;
  return (
    <StepEditSheet
      step={editing.step}
      values={editing.values}
      when={editing.when}
      whenChoices={editing.when === 'now' ? [] : [editing.when]}
      onValue={(key, value) =>
        setEditing({ ...editing, values: { ...editing.values, [key]: value } })
      }
      onWhen={(when) => setEditing({ ...editing, when, atInput: undefined })}
      atValue={editing.atInput ?? localTime(editing.when)}
      onAt={(value) => setEditing({ ...editing, atInput: value })}
      onSave={() => void plans.save()}
      onRemove={() => void plans.remove(editing.step.id)}
      onClose={() => setEditing(undefined)}
      error={plans.validation}
    />
  );
}
