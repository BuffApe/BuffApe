import { z } from 'zod';
import { zId } from '../common.ts';

/** The content module's shapes; its routes are in `content.ts`, which exports these too. */

export const CONTENT_VERSION_STATES = ['draft', 'published', 'previous'] as const;
/** `qa`: a generation run is working on the set; its drafts refuse edits until the run hands it on. */
export const CONTENT_SET_STATES = [
  'drafting',
  'qa',
  'in_review',
  'published',
  'rolled_back',
] as const;
export type ContentVersionState = (typeof CONTENT_VERSION_STATES)[number];
export type ContentSetState = (typeof CONTENT_SET_STATES)[number];

/** A kind a module adds to content's registry (`contentKinds.add`), e.g. `tip`. */
export const zKind = z.string().trim().min(1).max(60);
/** An item's key within its kind, e.g. `welcome`. Readers fetch it in a URL, so no slashes. */
export const zKey = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,99}$/, 'lowercase letters, digits, dots, dashes or underscores');
/** A version's content: an object, checked on the server by its kind's schema. */
export const Content = z.record(z.string(), z.unknown());

/** Anything publishable, in one language. Its live and draft versions are pointers. */
export const ContentItem = z.object({
  id: zId,
  kind: z.string(),
  key: z.string(),
  locale: z.string(),
  /** The item this one translates (a locale variant), if any. */
  sourceItemId: zId.nullable(),
  liveVersionId: zId.nullable(),
  draftVersionId: zId.nullable(),
});
export type ContentItem = z.infer<typeof ContentItem>;

/** An item in the items list. */
export const ContentItemRow = ContentItem.extend({
  /** A language variant whose source has published a newer version since its draft was saved. */
  outdated: z.boolean(),
});
export type ContentItemRow = z.infer<typeof ContentItemRow>;

/** A kind's code checks at a draft's last save, by code: the reason it fails, or null when it passes. */
export const ContentCheckResults = z.record(z.string(), z.string().nullable());
export type ContentCheckResults = z.infer<typeof ContentCheckResults>;

/** Why one try of a generated draft failed: a code check (its code) or AI QA (`check: null`). */
export const ContentQaReason = z.object({
  /** Which try, from 1. */
  attempt: z.number().int().min(1),
  check: z.string().nullable(),
  text: z.string(),
});
export type ContentQaReason = z.infer<typeof ContentQaReason>;

/**
 * A generation run's record of a draft's tries through its code checks and AI QA: whether the
 * last try (the content saved now) passed, how many tries it took (the first and at most two
 * regenerations), and why each failed try failed, oldest first.
 */
export const ContentQa = z.object({
  passed: z.boolean(),
  attempts: z.number().int().min(1),
  reasons: z.array(ContentQaReason),
});
export type ContentQa = z.infer<typeof ContentQa>;

/** One state of an item, without its content. */
export const ContentVersionRow = z.object({
  id: zId,
  itemId: zId,
  versionNo: z.number().int(),
  state: z.enum(CONTENT_VERSION_STATES),
  setId: zId.nullable(),
  sourceVersionId: zId.nullable(),
  editedByHand: z.boolean(),
  checks: ContentCheckResults,
  /** The generation run that wrote it, if any. */
  runId: zId.nullable(),
  qa: ContentQa.nullable(),
  createdBy: z.string(),
  createdAt: z.iso.datetime(),
  publishedAt: z.iso.datetime().nullable(),
});
export type ContentVersionRow = z.infer<typeof ContentVersionRow>;

export const ContentVersion = ContentVersionRow.extend({ content: Content });
export type ContentVersion = z.infer<typeof ContentVersion>;

/** An item with its versions, newest first. */
export const ContentItemDetail = ContentItem.extend({ versions: z.array(ContentVersionRow) });
export type ContentItemDetail = z.infer<typeof ContentItemDetail>;

/** A group of drafts reviewed and published together. */
export const ContentSet = z.object({
  id: zId,
  displayId: z.string(),
  kind: z.string(),
  title: z.string(),
  /** Set for a translation set. */
  locale: z.string().nullable(),
  state: z.enum(CONTENT_SET_STATES),
  /** The reviewer's note when the set was last sent back. */
  note: z.string().nullable(),
  approvedBy: z.string().nullable(),
  approvedAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  createdBy: z.string(),
  createdAt: z.iso.datetime(),
});
export type ContentSet = z.infer<typeof ContentSet>;

/** A set in the sets list, with how many versions it holds. */
export const ContentSetRow = ContentSet.extend({ versionCount: z.number().int() });
export type ContentSetRow = z.infer<typeof ContentSetRow>;

/** A draft that is in no set yet: what can be added to a set. */
export const ContentDraftRow = z.object({
  versionId: zId,
  itemId: zId,
  kind: z.string(),
  key: z.string(),
  locale: z.string(),
  versionNo: z.number().int(),
  editedByHand: z.boolean(),
});
export type ContentDraftRow = z.infer<typeof ContentDraftRow>;

/** A set with its versions, each with the item it belongs to. */
export const ContentSetDetail = ContentSet.extend({
  versions: z.array(
    ContentVersionRow.extend({
      kind: z.string(),
      key: z.string(),
      locale: z.string(),
      liveVersionId: zId.nullable(),
    }),
  ),
});
export type ContentSetDetail = z.infer<typeof ContentSetDetail>;

/**
 * What a reader gets: the content in their language, or the nearest one (`locale` says which),
 * and the number of the version served, so a reader can record which version it saw.
 */
export const ContentRead = z.object({
  kind: z.string(),
  key: z.string(),
  locale: z.string(),
  versionNo: z.number().int(),
  content: Content,
});
export type ContentRead = z.infer<typeof ContentRead>;

/**
 * The header that carries a preview token. Never put the token in a URL: URLs end up in logs,
 * history and referrers.
 */
export const PREVIEW_HEADER = 'x-ape-preview';

/**
 * How the admin console hands a preview token to the embedded app: the iframe's name is this
 * prefix and the token. The app reads `window.name` once and clears it. Unlike a URL (even its
 * fragment, which the app's router keeps), a frame's name never reaches a server, the router,
 * history or a referrer.
 */
export const PREVIEW_FRAME_PREFIX = 'ape-preview:';

export const PreviewToken = z.object({ token: z.string(), expiresAt: z.iso.datetime() });
export type PreviewToken = z.infer<typeof PreviewToken>;
