import { z } from 'zod';
import { BRAND_DIRECTIONS } from './workbench-plan.ts';

/**
 * What Git shows of a merge: the commit on main that brought the head in, its parents, and the
 * commits and merge commits in base..head. `second` is the head's second parent, when it has one.
 */
export type ObservedMerge = Readonly<{
  commit: string;
  parents: number;
  commits: number;
  merges?: number;
  second?: string;
}>;
/**
 * The one source for a merge's revert command and for the pattern a saved choice must match.
 * Undefined when no command is known to undo exactly this change: a person decides then.
 */
export function revertCommand(
  base: string,
  head: string,
  observed: ObservedMerge,
): string | undefined {
  // Main moved straight to the head: a fast-forward, whatever the head's own parents are.
  if (observed.commit !== head)
    return observed.parents > 1 ? `git revert -m 1 ${observed.commit}` : undefined;
  // The studio's catch-up merged main into the branch: parent 2 is the base the change left.
  if (observed.parents > 1) return observed.second === base ? `git revert -m 2 ${head}` : undefined;
  if (observed.merges) return undefined;
  return observed.commits > 1 ? `git revert ${base}..${head}` : `git revert ${head}`;
}
const shapes: ObservedMerge[] = [
  { commit: '@C@', parents: 2, commits: 1 },
  { commit: '@H@', parents: 2, commits: 3, merges: 1, second: '@B@' },
  { commit: '@H@', parents: 1, commits: 1 },
  { commit: '@H@', parents: 1, commits: 2 },
];
const revertPattern = new RegExp(
  `^(?:${shapes
    .map((shape) => revertCommand('@B@', '@H@', shape) as string)
    .map((form) => form.replaceAll('.', '\\.').replace(/@[BHC]@/g, '[a-f0-9]{40}'))
    .join('|')})$`,
);

/** Studio-owned pre-production choices; absent facts mean unknown, never permission. */
export const autoChoiceSchema = z
  .object({
    step: z.enum(['brief', 'plan', 'journeys', 'structure', 'brand', 'prototype', 'merge']),
    agent: z.string().min(1),
    by: z.string().min(1),
    at: z.iso.datetime(),
    commit: z.string().regex(/^[a-f0-9]{40}$/),
    change: z
      .string()
      .regex(/^C-\d{3,}$/)
      .optional(),
    direction: z.enum(BRAND_DIRECTIONS).optional(),
    version: z.number().int().positive().optional(),
    screen: z.string().optional(),
    revert: z.string().regex(revertPattern).optional(),
  })
  .refine((choice) =>
    choice.step === 'merge'
      ? !!choice.change && choice.revert !== undefined
      : choice.revert === undefined,
  );
export type AutoChoice = z.infer<typeof autoChoiceSchema>;
export const autoChoicesSchema = z.array(autoChoiceSchema);
