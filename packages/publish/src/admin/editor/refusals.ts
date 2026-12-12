// What a refused save or publish means on screen: P1's banner for the first problem, and each
// refused setting's message under its field in the settings panel.
import type { BlockProblem } from '@buffcore/contracts/content';

export interface Refused {
  /** The first problem's block, by its place in the body. */
  index: number;
  problem: BlockProblem['problem'];
  type: string;
  /** For a setting: its name (the first issue's), else ''. */
  field: string;
  /** Problems by block index, then setting name. */
  issues: Record<number, Record<string, string>>;
}

/** The refusal in an API error's details, or null when it isn't a block refusal. */
export function refusedOf(error: unknown): Refused | null {
  const details = (error as { details?: { problems?: BlockProblem[] } } | null)?.details;
  const problems = details?.problems ?? [];
  const [first] = problems;
  if (!first) return null;
  const issues: Refused['issues'] = {};
  for (const p of problems) {
    for (const issue of p.issues ?? []) {
      const name = issue.path.split(/[/.]/)[0] as string;
      issues[p.index] = { ...issues[p.index], [name]: issue.message };
    }
  }
  const field = first.issues?.[0]?.path.split(/[/.]/)[0] ?? '';
  return { index: first.index, problem: first.problem, type: first.type, field, issues };
}

/** An API error's code, if it has one. */
export const codeOf = (error: unknown): string | undefined =>
  (error as { code?: string } | null)?.code;
