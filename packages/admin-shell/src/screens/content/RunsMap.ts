// The generation routes' answers as the generation views show them: a run, its items' checks and
// tries, the QA report's items, and a version's provenance. Plain functions; `t` words the reasons.
import type { ContentCheckResults, ContentQa } from '@buffcore/contracts/content';
import type {
  GenerationRun,
  GenerationRunItem,
  GenerationRunRow,
  Provenance as ProvenanceAnswer,
} from '@buffcore/contracts/generation';
import type { T } from '@buffcore/i18n';
import type {
  CheckResult,
  ItemQa,
  Provenance,
  QaResult,
  RunDetail,
  RunRow,
  TryReason,
} from './generation-types.ts';

/** How often a working run, or a set with an item regenerating, is read again. */
export const RUN_POLL_MS = 3000;

/** The code checks in their order, each with why it failed (nothing when it passed). */
export const checkList = (checks: ContentCheckResults): CheckResult[] =>
  Object.entries(checks).map(([code, reason]) => (reason ? { code, reason } : { code }));

/** Why each try failed: "check: text", or "AI QA: text" when AI QA failed it. */
export const tryReasons = (qa: ContentQa | null, t: T): TryReason[] =>
  (qa?.reasons ?? []).map((r) => ({
    attempt: r.attempt,
    text: r.check ? `${r.check}: ${r.text}` : t('admin.generation.qa.aiReason', { text: r.text }),
  }));

/** How a saved try came through, when no run is working on it. */
const settled = (qa: ContentQa | null): QaResult =>
  !qa ? 'unchecked' : !qa.passed ? 'flagged' : qa.attempts > 1 ? 'regenerated' : 'passed';

/**
 * An item's checks and tries. While a run is on its first try, `qa` is still empty: that is try 1.
 * An item no run checked (its run stopped first) is "Not checked".
 */
export const itemQa = (item: GenerationRunItem, t: T): ItemQa => ({
  result: item.result ?? 'unchecked',
  attempts: item.qa?.attempts ?? 1,
  checks: checkList(item.checks),
  reasons: tryReasons(item.qa, t),
  costMicro: item.costMicroUsd,
  ...(item.note ? { note: item.note } : {}),
});

export const runRow = (run: GenerationRunRow): RunRow => ({
  id: run.id,
  displayId: run.displayId,
  kind: run.kind,
  purpose: run.purpose,
  setTitle: run.setTitle,
  status: run.status,
  itemCount: run.itemCount,
  flaggedCount: run.flaggedCount,
  costMicro: run.costMicroUsd,
  startedBy: run.startedBy,
  startedAt: run.startedAt,
});

export const runDetail = (run: GenerationRun, t: T): RunDetail => ({
  ...runRow(run),
  setId: run.setId,
  setState: run.setState,
  input: run.input,
  estimateMicro: run.estimateMicroUsd,
  endedAt: run.endedAt,
  error: run.error,
  items: run.items.map((item) => ({
    itemId: item.itemId,
    key: item.key,
    qa: itemQa(item, t),
    ...(item.movedTo ? { movedTo: item.movedTo.displayId } : {}),
  })),
});

/** Provenance as the sheet shows it: the run's calls by profile version and model. */
export const provenance = (p: ProvenanceAnswer, t: T): Provenance => ({
  key: p.key,
  versionNo: p.versionNo,
  createdBy: p.createdBy,
  createdAt: p.createdAt,
  editedByHand: p.editedByHand,
  run: p.run && { id: p.run.id, displayId: p.run.displayId },
  profiles: p.calls.map((c) => ({
    purpose: c.purpose,
    version: c.profileVersion,
    provider: c.provider,
    model: c.model,
  })),
  qa: p.qa && {
    result: settled(p.qa),
    attempts: p.qa.attempts,
    checks: checkList(p.checks),
    reasons: tryReasons(p.qa, t),
    costMicro: 0,
  },
  set: p.set && { title: p.set.title, displayId: p.set.displayId },
  approvedBy: p.approvedBy,
  publishedAt: p.approvedAt ?? p.publishedAt,
});
