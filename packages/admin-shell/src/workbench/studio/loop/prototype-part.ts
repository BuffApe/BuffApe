import { type MarkScroll, markScroll } from '@buffcore/contracts/workbench';
import { z } from 'zod';

/**
 * The part at a point of the framed app: its name (when it has one) and its box, in the app's px,
 * and how far the app is scrolled.
 */
export type PrototypePart = {
  name?: string;
  box: { x: number; y: number; w: number; h: number };
  scroll?: MarkScroll;
};
/** An answer longer than this is refused whole: a name and a box are far smaller. */
export const PROTOTYPE_PART = 1_024;
/** How long the studio waits for the answer before it says "this spot" instead (ms). */
export const PART_WAIT = 1_500;
const size = z.number().int().min(0).max(100_000);
const spot = z.strictObject({
  type: z.literal('ape:prototype:spot'),
  version: z.literal(2),
  navigation: z.string().uuid(),
  document: z.string().uuid(),
  ask: z.number().int().min(1).max(1_000_000),
  // One short line, never control characters: the part's label, not the app's content.
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u)
    .optional(),
  box: z.strictObject({ x: size, y: size, w: size, h: size }),
  scroll: markScroll.optional(),
});
type Expected = { navigation: string; document: string };

/**
 * One answer read strictly. Undefined when it is not a spot answer at all; `refused` when it is
 * one but too long, malformed, or for another navigation or document; else the part.
 */
export function prototypeSpot(
  data: unknown,
  expected: Expected,
): { ask: number; part: PrototypePart } | 'refused' | undefined {
  if (typeof data !== 'string' || !data.includes('"ape:prototype:spot"')) return;
  if (data.length > PROTOTYPE_PART) return 'refused';
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return 'refused';
  }
  const answer = spot.safeParse(value);
  if (
    !answer.success ||
    answer.data.navigation !== expected.navigation ||
    answer.data.document !== expected.document
  )
    return 'refused';
  const { ask, name, box, scroll } = answer.data;
  return { ask, part: { ...(name ? { name } : {}), box, ...(scroll ? { scroll } : {}) } };
}

/**
 * The studio's side of "what is at this point": one ask at a time on the current document's
 * private port. A newer ask, a new hello (cancel), an answer that is refused or late all settle
 * the waiting ask with undefined, so the caller says "this spot".
 */
export function partAsker() {
  let count = 0;
  let waiting: { ask: number; done: (part?: PrototypePart) => void } | undefined;
  const settle = (part?: PrototypePart) => {
    const current = waiting;
    waiting = undefined;
    current?.done(part);
  };
  return {
    ask(port: MessagePort, expected: Expected, x: number, y: number) {
      settle();
      count += 1;
      const ask = count;
      return new Promise<PrototypePart | undefined>((resolve) => {
        const timer = setTimeout(() => waiting?.ask === ask && settle(), PART_WAIT);
        waiting = {
          ask,
          done: (part) => {
            clearTimeout(timer);
            resolve(part);
          },
        };
        try {
          port.postMessage(
            JSON.stringify({
              type: 'ape:prototype:part',
              version: 2,
              ...expected,
              ask,
              x: Math.max(0, Math.round(x)),
              y: Math.max(0, Math.round(y)),
            }),
          );
        } catch {
          settle();
        }
      });
    },
    /** True when the message was a spot answer (taken or refused), so nothing else reads it. */
    receive(data: unknown, expected: Expected) {
      const answer = prototypeSpot(data, expected);
      if (answer === undefined) return false;
      if (answer === 'refused') settle();
      else if (answer.ask === waiting?.ask) settle(answer.part);
      return true;
    },
    cancel: () => settle(),
  };
}
