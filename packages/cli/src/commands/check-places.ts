import { findRoot } from '../project.ts';
import { approvalRule } from './approval-rules.ts';
import { readGrants } from './extension/grants.ts';
import { fingerprint, placesMissing, readPlaces } from './extension/places-approval.ts';
import { t } from './extension/places-messages.ts';

export async function placesProblems(root: string): Promise<string[]> {
  try {
    const missing = placesMissing(root, await readGrants(root));
    if (!missing.length) return [];
    const expected = JSON.stringify(approvalRule(root, 'places'));
    const { approvals } = readPlaces(root);
    return missing.map((place) =>
      t(
        approvals.some(
          (a) =>
            a.signatures[0]?.fingerprint === fingerprint(place) &&
            JSON.stringify(a.rule) !== expected,
        )
          ? 'places.rule'
          : 'places.missing',
        { ...place },
      ),
    );
  } catch (error) {
    return [error instanceof Error ? error.message : t('places.record')];
  }
}

/** Also run by the existing product lint/deploy boundary door, including older products. */
export async function checkPlaces(root = findRoot()): Promise<void> {
  const problems = await placesProblems(root);
  if (!problems.length) return;
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
