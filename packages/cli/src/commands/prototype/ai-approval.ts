// When Autopilot may ask an approver turn to approve a prototype version (S4). All must hold, or the
// version waits for a person with the first reason that failed:
//  - the report drew at least the floor for every scene (S3b's per-scene judge), and the selector ran
//    or recorded why it did not (S3c);
//  - every check passed: no problem, no scene that failed to load or threw;
//  - design/critique.md reviews this commit and has no P0;
//  - the second selector turn agreed. The conservative reading: every pick the second turn added was
//    drawn (and, since every check passed, passed). A full run asks no selector and draws every look,
//    so it agrees; any other skip, or a second turn that did not answer, cannot have agreed.
import type { SnapshotReport } from './report.ts';
import { meetsFloor } from './snapshot-matrix.ts';

/** Why a version waits for a person instead of an approver turn. */
export type AiBlock = 'floor' | 'selector' | 'checks' | 'critique' | 'p0' | 'agreement';

type Report = Pick<
  SnapshotReport,
  'commit' | 'matrix' | 'scenes' | 'themes' | 'locales' | 'selector' | 'problems'
>;

/** The commit a critique names in its first heading (`# Critique · <product> · <commit>`). */
export function critiqueCommit(text: string): string | undefined {
  const heading = text.split('\n').find((line) => line.startsWith('# '));
  return heading?.match(/\b([0-9a-f]{7,40})\s*$/)?.[1];
}

/**
 * A P0 anywhere a line starts with one: a bullet or numbered item (`- **P0**`, `1. **P0**`,
 * `- **P0:**`, `- P0:`), a heading (`## P0`), the line itself (`P0 —`), or a mark inside a line
 * (`- [P0]`, `| P0 |`, `(P0)`). The critique has no
 * structured form (ape-critique writes Markdown), so it is read line by line, erring towards a P0.
 */
export const hasP0 = (text: string) =>
  /^\s*(?:#{1,6}\s*|[-*+]\s*|\d+[.)]\s*)?(?:\*\*|__|\*|_)?\s*P0(?![0-9])/im.test(text) ||
  // Marked inside a line: `- [P0]`, `| P0 |`, `(P0)`.
  /[[(|]\s*P0\s*[)\]|]/i.test(text);

/** Every pick of the second selector turn was drawn: a look in the scene's extraLooks, else redrawn. */
export function secondTurnAgreed(report: Report): boolean {
  const selector = report.selector;
  if (!selector) return false;
  if (selector.skipped === 'full') return true;
  if (selector.skipped || selector.turns[1]?.state !== 'done') return false;
  return selector.picks
    .filter((pick) => pick.turn === 2)
    .every((pick) => {
      const scene = report.scenes.find((entry) => entry.key === pick.scene);
      if (!scene) return false;
      return pick.look ? !!scene.extraLooks?.includes(pick.look) : scene.reusedFrom === undefined;
    });
}

/** What the report alone decides, before any critique turn runs. */
export function reportBlock(report: Report): AiBlock | undefined {
  if (!meetsFloor(report)) return 'floor';
  if (!report.selector) return 'selector';
  const broken = report.scenes.some((scene) => 'loadFailure' in scene || 'scriptError' in scene);
  if (report.problems.length || broken) return 'checks';
  if (!secondTurnAgreed(report)) return 'agreement';
  return undefined;
}

/** The critique the studio's fresh turn wrote for this report: it names the commit, and no P0. */
export function critiqueBlock(report: Report, critique: string | undefined): AiBlock | undefined {
  const named = critique === undefined ? undefined : critiqueCommit(critique);
  if (!critique || !named || !report.commit.startsWith(named)) return 'critique';
  return hasP0(critique) ? 'p0' : undefined;
}

/** The first condition that fails, or undefined when an approver turn may decide. */
export const aiApprovalBlock = (report: Report, critique: string | undefined) =>
  reportBlock(report) ?? critiqueBlock(report, critique);

/**
 * Every scene drawn in the full matrix (S4, milestones): each scene judged by its own matrix and the
 * looks it actually has (S3b's meetsFloor), never by `report.matrix` alone. Reused scenes count.
 */
export const meetsFull = (report: Pick<Report, 'matrix' | 'scenes' | 'themes' | 'locales'>) =>
  meetsFloor(report) && report.scenes.every((scene) => (scene.matrix ?? 'full') === 'full');
