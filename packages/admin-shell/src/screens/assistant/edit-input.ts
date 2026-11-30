import type { PlanStep } from './types.ts';

export const fieldValues = (step: PlanStep) =>
  Object.fromEntries(step.fields.map((f) => [f.key, f.value]));

/** Replace only visible body fields. Addressing, recipients and unknown fields are immutable here. */
export function editedInput(step: PlanStep, values: Readonly<Record<string, string>>) {
  const input = step.input ?? {};
  const body = { ...((input.body ?? {}) as Record<string, unknown>) };
  for (const field of step.fields) {
    if (field.key === 'recipients') continue;
    const value = values[field.key] ?? field.value;
    if (!Object.hasOwn(body, field.key) && value === '') continue;
    if (field.kind === 'json') body[field.key] = JSON.parse(value);
    else if (field.kind === 'number') {
      if (!value.trim() || !Number.isFinite(Number(value))) throw new Error('Invalid number');
      body[field.key] = Number(value);
    } else if (field.kind === 'boolean') body[field.key] = value === 'true';
    else body[field.key] = value;
  }
  return { ...input, ...(input.body !== undefined || step.fields.length ? { body } : {}) };
}
