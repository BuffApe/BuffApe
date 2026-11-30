// Generation runs (the `generation` feature): the kinds a run generates, the estimate, start,
// translating a published set, list, a run with its items, cancel, a set's QA report, sending one
// item back, and a version's provenance.
import { z } from 'zod';
import { cursorQuery, page, zId, zLocale } from '../common.ts';
import { route } from '../route.ts';
import {
  CONTENT_SET_STATES,
  CONTENT_VERSION_STATES,
  ContentCheckResults,
  ContentQa,
  zKind,
} from './content-schemas.ts';

/** Waiting for the worker, working, done (its set went to review), cancelled, or failed. */
export const RUN_STATUSES = ['queued', 'running', 'done', 'cancelled', 'failed'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/**
 * How an item came through its tries: `working` (a run on its set has tries left on it), `passed`
 * on its first try, `regenerated` (passed after regenerating), or `flagged` (its last try failed: a
 * person reads why before approving it).
 */
export const QA_RESULTS = ['working', 'passed', 'regenerated', 'flagged'] as const;
export type QaResult = (typeof QA_RESULTS)[number];

/** A content kind a run can generate, and the purpose that generates it. */
export const GenerationKind = z.object({ kind: z.string(), purpose: z.string() });
export type GenerationKind = z.infer<typeof GenerationKind>;

/** What a run will likely cost and take, from its purposes' recent calls. */
export const RunEstimate = z.object({
  costMicroUsd: z.number(),
  seconds: z.number(),
  /** How many recent calls it comes from. */
  calls: z.number(),
});
export type RunEstimate = z.infer<typeof RunEstimate>;

/** A run in the list. */
export const GenerationRunRow = z.object({
  id: zId,
  displayId: z.string(),
  /** The content kind it generates. */
  kind: z.string(),
  /** The purpose that generates it, e.g. `content.generate.tip`. */
  purpose: z.string(),
  setId: zId,
  setTitle: z.string(),
  /** Where its set is now: a done run's set may since be published, sent back or rolled back. */
  setState: z.enum(CONTENT_SET_STATES),
  status: z.enum(RUN_STATUSES),
  /** Drafts the run wrote. */
  itemCount: z.number(),
  /** Of those, the ones flagged: their last try failed. */
  flaggedCount: z.number(),
  /** The sum of its AI calls so far (stored when it ends). */
  costMicroUsd: z.number(),
  startedBy: z.string(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
});
export type GenerationRunRow = z.infer<typeof GenerationRunRow>;

/** A draft a run wrote, with its code checks, its tries and how it came through them. */
export const GenerationRunItem = z.object({
  itemId: zId,
  versionId: zId,
  key: z.string(),
  locale: z.string(),
  checks: ContentCheckResults,
  qa: ContentQa.nullable(),
  /** Null when no run checked it (written by hand, or its run stopped first). */
  result: z.enum(QA_RESULTS).nullable(),
  /** What its own AI calls cost: AI QA and regenerations (the run's first call is the run's). */
  costMicroUsd: z.number(),
  /** The reviewer's note, while it regenerates after being sent back. */
  note: z.string().nullable(),
  /**
   * In a run's items: a later run (an item sent back from review) regenerated this item, so its
   * draft, checks and tries are now that run's. Null otherwise, and always in the QA report.
   */
  movedTo: z.object({ id: zId, displayId: z.string() }).nullable(),
});
export type GenerationRunItem = z.infer<typeof GenerationRunItem>;

/** A run with what it was started with and the drafts it wrote. */
export const GenerationRun = GenerationRunRow.extend({
  /** The kind's input, as it was checked. */
  input: z.unknown(),
  /** The estimate when it started; null when there was none. */
  estimateMicroUsd: z.number().nullable(),
  /** Why a failed run stopped. */
  error: z.string().nullable(),
  /** A run that regenerates one item sent back from review: the item and the reviewer's note. */
  redo: z.object({ itemId: zId, note: z.string() }).nullable(),
  items: z.array(GenerationRunItem),
});
export type GenerationRun = z.infer<typeof GenerationRun>;

/**
 * A set's QA report: the run that wrote it, what every run on it cost, and each of its items with
 * its checks, tries and result.
 */
export const QaReport = z.object({
  setId: zId,
  run: GenerationRunRow.pick({ id: true, displayId: true, status: true }),
  /** Every AI call of the runs on the set: generation, AI QA, regenerations, items sent back. */
  costMicroUsd: z.number(),
  items: z.array(GenerationRunItem),
});
export type QaReport = z.infer<typeof QaReport>;

/** A profile version that worked on a run: its calls and what they cost. */
export const ProvenanceCall = z.object({
  purpose: z.string(),
  profileVersion: z.number(),
  provider: z.string(),
  model: z.string(),
  calls: z.number(),
  costMicroUsd: z.number(),
});
export type ProvenanceCall = z.infer<typeof ProvenanceCall>;

/**
 * Where a version came from: who made it, the run that wrote it (its purpose, cost and who started
 * it) and the profile versions and models its calls ran on, its checks and QA result, whether a
 * person edited it, and who approved its set.
 */
export const Provenance = z.object({
  versionId: zId,
  itemId: zId,
  kind: z.string(),
  key: z.string(),
  locale: z.string(),
  versionNo: z.number(),
  state: z.enum(CONTENT_VERSION_STATES),
  createdBy: z.string(),
  createdAt: z.iso.datetime(),
  editedByHand: z.boolean(),
  checks: ContentCheckResults,
  qa: ContentQa.nullable(),
  /** The run that wrote it; null for a version a person wrote. */
  run: GenerationRunRow.pick({
    id: true,
    displayId: true,
    purpose: true,
    status: true,
    costMicroUsd: true,
    startedBy: true,
    startedAt: true,
  }).nullable(),
  /** The run's AI calls by profile version and model, oldest first. */
  calls: z.array(ProvenanceCall),
  set: z
    .object({
      id: zId,
      displayId: z.string(),
      title: z.string(),
      state: z.enum(CONTENT_SET_STATES),
    })
    .nullable(),
  approvedBy: z.string().nullable(),
  approvedAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
});
export type Provenance = z.infer<typeof Provenance>;

const runParams = z.object({ runId: zId });
const roles = ['owner'] as const;

export const listGenerationKinds = route({
  method: 'GET',
  path: '/v1/admin/generation/kinds',
  response: z.object({ items: z.array(GenerationKind) }),
  roles,
  name: 'list_kinds',
  description: 'The content kinds a run can generate, each with the purpose that generates it.',
  closedBecause: "An operator's console action",
});

export const estimateGenerationRun = route({
  method: 'GET',
  path: '/v1/admin/generation/estimate',
  query: z.object({ kind: zKind }),
  response: z.object({ estimate: RunEstimate.nullable() }),
  roles,
  name: 'estimate_run',
  description: `What a run of this kind will likely cost and take, from its purpose's recent calls; null when there are none yet.`,
  closedBecause: "An operator's console action",
});

export const startGenerationRun = route({
  method: 'POST',
  path: '/v1/admin/generation/runs',
  body: z.object({
    kind: zKind,
    /** The title of the new set the run writes into. */
    title: z.string().trim().min(1).max(120),
    /** Checked against the kind's input schema. */
    input: z.record(z.string(), z.unknown()),
  }),
  response: GenerationRun,
  roles,
  name: 'start_run',
  action: { risk: 'high' },
  description: `Start a generation run: a new set, held while the run works, and a job on the worker that generates the kind's items through its purpose, saves them as drafts, puts each through its code checks and AI QA (regenerating a failed one with the reasons, at most twice, then flagging it) and submits the set for review. The input must fit the kind's input schema. Spends money: read the estimate first.`,
  closedBecause: "An operator's console action",
});

export const translateContentSet = route({
  method: 'POST',
  path: '/v1/admin/generation/sets/:setId/translate',
  params: z.object({ setId: zId }),
  body: z.object({
    /** The language to translate into: one the product offers, not the set's own. */
    locale: zLocale,
    /** The title of the new set the run writes into. */
    title: z.string().trim().min(1).max(120),
  }),
  response: GenerationRun,
  roles,
  name: 'start_translation',
  action: { risk: 'high' },
  description: `Translate a published set into another language with AI (i18n.translate): a new set in that language, held while the run works, and a job on the worker that writes each item's translation as a language variant of it, puts each through the translation checks (same shape, placeholders kept, glossary terms used), the kind's own checks and AI QA in that language (translating a failed one again with the reasons, at most twice, then flagging it), and submits the set for review. Refused for a kind only people translate (legal texts). Spends money.`,
  closedBecause: "An operator's console action",
});

export const listGenerationRuns = route({
  method: 'GET',
  path: '/v1/admin/generation/runs',
  query: cursorQuery.extend({
    cursor: zId.optional(),
    kind: zKind.optional(),
    status: z.enum(RUN_STATUSES).optional(),
  }),
  response: page(GenerationRunRow),
  roles,
  name: 'list_runs',
  description: 'Generation runs, newest first. Filter by kind and status.',
  closedBecause: "An operator's console action",
});

export const getGenerationRun = route({
  method: 'GET',
  path: '/v1/admin/generation/runs/:runId',
  params: runParams,
  response: GenerationRun,
  roles,
  name: 'get_run',
  description: `One generation run, with its input and the drafts it wrote: their checks, tries, result and cost.`,
  closedBecause: "An operator's console action",
});

export const cancelGenerationRun = route({
  method: 'POST',
  path: '/v1/admin/generation/runs/:runId/cancel',
  params: runParams,
  response: GenerationRun,
  roles,
  name: 'cancel_run',
  action: { risk: 'low' },
  description: `Cancel a run that is queued or running: it stops before its next AI call (a call under way is stopped), writes nothing more, and lets go of its set.`,
  closedBecause: "An operator's console action",
});

export const getQaReport = route({
  method: 'GET',
  path: '/v1/admin/generation/sets/:setId/qa-report',
  params: z.object({ setId: zId }),
  response: z.object({ report: QaReport.nullable() }),
  roles,
  name: 'get_qa_report',
  description: `A set's QA report: the run that wrote it, the cost of every run on it, and each item's code checks, tries (with why each failed) and result: working, passed, regenerated or flagged. Null for a set no run wrote.`,
  closedBecause: "An operator's console action",
});

export const sendBackGenerationItem = route({
  method: 'POST',
  path: '/v1/admin/generation/versions/:versionId/send-back',
  params: z.object({ versionId: zId }),
  body: z.object({ note: z.string().trim().min(1).max(2000) }),
  response: GenerationRun,
  roles,
  name: 'send_back_item',
  action: { risk: 'high' },
  description: `Send one item of a set in review back to regenerate with a note (a version a run wrote): a run regenerates it with the note, then through code checks and AI QA, regenerating at most twice more. The set waits, then returns to review; its review item stays open. Spends money.`,
  closedBecause: "An operator's console action",
});

export const getProvenance = route({
  method: 'GET',
  path: '/v1/admin/generation/provenance/:versionId',
  params: z.object({ versionId: zId }),
  response: Provenance,
  roles,
  name: 'get_provenance',
  description: `Where a content version came from: who made it, its run (purpose, cost, who started it) and the profile versions and models of its calls, its checks and QA result, hand edits, and who approved its set.`,
  closedBecause: "An operator's console action",
});
