import type { RouteDef, RouteInput } from '@buffcore/contracts';
import {
  AssistantAsk as AskSchema,
  type AssistantAsk,
  type approvePlan,
  type continuePlan,
  type discardPlan,
  editStep,
  type makePlan,
  removeStep,
  type stopPlan,
} from '@buffcore/contracts/automation';
import { useT } from '@buffcore/i18n/react';
import type { Client } from '@buffcore/sdk';
import { useState } from 'react';
import { editedInput } from './edit-input.ts';
import type { PlanStep } from './types.ts';

export interface Editing {
  step: PlanStep;
  values: Record<string, string>;
  when: string;
  atInput?: string;
}

/** All writes replace the same ask and refresh its poll; no optimistic approval or execution. */
export function usePlan(
  api: Client,
  ask: AssistantAsk | undefined,
  update: (ask: AssistantAsk) => void,
) {
  const t = useT();
  const [editing, setEditing] = useState<Editing>();
  const [validation, setValidation] = useState<string>();
  const { write, error, pending } = useWrite(api, update);
  const params = { askId: ask?.id ?? '' };
  const run = (
    route:
      | typeof makePlan
      | typeof approvePlan
      | typeof discardPlan
      | typeof continuePlan
      | typeof stopPlan,
  ) => write(route, { params });
  const remove = async (stepId: string) => {
    if (await write(removeStep, { params: { ...params, stepId } })) setEditing(undefined);
  };
  const save = async () => {
    if (!editing) return;
    setValidation(undefined);
    const parsed = parseEdit(editing, t('admin.assistant.invalidInput'));
    if (parsed instanceof Error) {
      setValidation(parsed.message);
      return;
    }
    if (await write(editStep, { params: { ...params, stepId: editing.step.id }, body: parsed }))
      setEditing(undefined);
  };
  return { editing, setEditing, error, pending, validation, save, remove, run };
}

function parseEdit(editing: Editing, message: string) {
  try {
    return {
      input: editedInput(editing.step, editing.values),
      when:
        editing.when === 'now' && !editing.atInput
          ? { kind: 'now' as const }
          : { kind: 'at' as const, at: new Date(editing.atInput || editing.when).toISOString() },
    };
  } catch {
    return new Error(message);
  }
}

function useWrite(api: Client, update: (ask: AssistantAsk) => void) {
  const t = useT();
  const [error, setError] = useState<Error>();
  const [pending, setPending] = useState(false);
  async function write<R extends RouteDef>(route: R, input: RouteInput<R>) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      update(AskSchema.parse(await api.call(route, input)));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e : new Error(t('admin.assistant.writeFailed')));
      return false;
    } finally {
      setPending(false);
    }
  }
  return { write, error, pending };
}
