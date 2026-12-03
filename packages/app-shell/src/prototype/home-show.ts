// The studio's preview tells the running app which journey step, or which sample data, to show,
// so a step never reloads the app. Development only, like the rest of the prototype home.
import { previewData } from './home-bridge.ts';
import type { PrototypePreviewData } from './home-types.ts';

export type PrototypeShow =
  | { journey: string; step: number }
  | { data: PrototypePreviewData }
  | Record<string, never>;

const keys = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const allowed = new Set(['type', 'version', 'navigation', 'document', 'journey', 'step', 'data']);

/**
 * One show message, read strictly: it arrives only on this document's private port (the studio's
 * end of the hello), names the current navigation and document nonce, and carries a journey key
 * with a step, or a preview data state, or neither (the app as it starts). It grants no action:
 * the app only replays its own journeys and seeds, as its panel already does.
 */
export function prototypeShow(
  data: unknown,
  expected: { navigation: string; nonce?: string },
): PrototypeShow | undefined {
  if (typeof data !== 'string' || data.length > 512 || !expected.nonce) return;
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(data);
  } catch {
    return;
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.has(key)) ||
    value.type !== 'ape:prototype:show' ||
    value.version !== 2 ||
    value.navigation !== expected.navigation ||
    value.document !== expected.nonce
  )
    return;
  const { journey, step, data: seed } = value;
  if (journey !== undefined) {
    if (
      typeof journey !== 'string' ||
      !keys.test(journey) ||
      typeof step !== 'number' ||
      !Number.isInteger(step) ||
      step < 0 ||
      step > 999 ||
      seed !== undefined
    )
      return;
    return { journey, step };
  }
  if (step !== undefined) return;
  if (seed === undefined) return {};
  const choice = previewData.find((entry) => entry === seed);
  return choice ? { data: choice } : undefined;
}
