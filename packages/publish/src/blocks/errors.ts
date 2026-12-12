import type { BlockProblem } from '@buffcore/contracts/content';
import { AppError } from '@buffcore/server';

/** Where in a block a problem sits: its settings' fields, its ID, its type or its version. */
function issuesOf(base: string, problem: BlockProblem) {
  const at = `${base}/${problem.index}`;
  if (problem.problem === 'invalid_settings')
    return (problem.issues ?? []).map((issue) => ({
      path: issue.path ? `${at}/settings/${issue.path}` : `${at}/settings`,
      message: issue.message,
    }));
  const field =
    problem.problem === 'duplicate_id'
      ? 'id'
      : problem.problem === 'unknown_type' || problem.problem === 'not_allowed'
        ? 'type'
        : 'version';
  return [{ path: `${at}/${field}`, message: problem.problem }];
}

/**
 * A body refused for its blocks: the code is the first problem's (contract 1's codes), and
 * `details` carry every problem and each one's path, e.g. `body/content/body/3/settings/title`.
 * Each message key is in `locales/`.
 */
export function blocksRefused(base: string, problems: readonly BlockProblem[]): AppError {
  const [first] = problems as [BlockProblem, ...BlockProblem[]];
  return new AppError(
    { code: first.problem, status: 400, messageKey: `publish.errors.blocks.${first.problem}` },
    { problems, issues: problems.flatMap((problem) => issuesOf(base, problem)) },
  );
}
