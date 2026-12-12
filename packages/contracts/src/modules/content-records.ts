import { z } from 'zod';
import { zId } from '../common.ts';
import { Body } from './content-blocks.ts';

/**
 * A kind's record on `content` (docs/plans/content-contracts.md, contract 2). A record is a
 * content item (`content-schemas.ts`) of a record kind: its versions hold `RecordContent`, its
 * locale variants are content's variants, and publishing, history and roll back are content's.
 * What a record adds: a public path, fields, a body of blocks, and a schedule.
 */

/** The layouts the frame has; a kind names the one its pages use. */
export const LAYOUTS = ['docs', 'blog', 'site'] as const;
export type Layout = (typeof LAYOUTS)[number];

/**
 * A public path, without the locale: `/`, `/pricing`, `/docs/getting-started/install`. Lowercase
 * segments of letters, digits and dashes; no trailing slash, no dots, no query. At most 8 levels.
 */
export const zPath = z
  .string()
  .max(300)
  .regex(
    /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,7})?$/,
    'a path like /docs/getting-started',
  );

/** Paths a product's pages can't take: the API, the admin console and content's own outputs. */
export const RESERVED_PATH_PREFIXES = [
  '/v1',
  '/admin',
  '/mcp',
  '/sitemap.xml',
  '/robots.txt',
  '/llms.txt',
  '/llms-full.txt',
  '/feed',
  '/media',
  '/sitemaps',
] as const;

/**
 * Where the admin console opens when a package answers the product's root (the product's `root`
 * setting, e.g. `site`): its start moves from `/` to here, and a page may never take it.
 */
export const CONSOLE_HOME_AT_ROOT = '/app';

/**
 * A path as a visitor might type it, made canonical: lowercased, slashes collapsed, the trailing
 * slash and any query or fragment dropped. The resolver normalizes first and redirects (301) when
 * the request differs from the canonical path.
 */
export function normalizePath(raw: string): string {
  const bare = raw
    .replace(/[?#].*$/s, '')
    .toLowerCase()
    .replace(/\/{2,}/g, '/');
  const trimmed = bare.replace(/\/+$/, '');
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** Whether a path is one a record may take. */
export const pathAllowed = (path: string): boolean =>
  zPath.safeParse(path).success &&
  !RESERVED_PATH_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * What a record's version holds, as content's `content`. `fields` are the kind's own fields,
 * checked by its schema with every field added through the seam. `path` is versioned, so a draft
 * may move a page; publishing it keeps the old path as a redirect.
 */
export const RecordContent = z.object({
  title: z.string().trim().min(1).max(200),
  path: zPath,
  /** For lists, search results, share cards and `llms.txt`. */
  summary: z.string().trim().max(500).optional(),
  fields: z.record(z.string(), z.unknown()),
  body: Body,
});
export type RecordContent = z.infer<typeof RecordContent>;

/**
 * Where a record stands, derived, never stored: `draft` (never published), `scheduled` (its
 * draft publishes at `publishAt`), `published` (live, maybe with a newer draft), `unpublished`
 * (was live, taken down; its versions stay).
 */
export const RECORD_STATUSES = ['draft', 'scheduled', 'published', 'unpublished'] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

/** A record in lists, the editor, the API and MCP: one item in one language. */
export const ContentRecord = z.object({
  itemId: zId,
  kind: z.string(),
  /** Content's key: stable, made once from the first path; renaming the path keeps it. */
  key: z.string(),
  locale: z.string(),
  /** The item it translates, for a locale variant. */
  sourceItemId: zId.nullable(),
  status: z.enum(RECORD_STATUSES),
  /** The live version's path, or the draft's when never published. */
  path: zPath,
  title: z.string(),
  liveVersionId: zId.nullable(),
  /** The draft, or null without one: what an update names as `baseVersionId`. */
  draftVersionId: zId.nullable(),
  /** When the draft publishes, if scheduled. */
  publishAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
});
export type ContentRecord = z.infer<typeof ContentRecord>;

/**
 * A draft's revision: 128 random bits in hex, stored with the draft and replaced on every save,
 * never derived from its content. A write that names the revision its caller saw is refused
 * (`draft_stale`) once anyone saved since.
 */
export const zRevision = z.string().regex(/^[0-9a-f]{32}$/);

/** A record with the content of the version asked for (its draft when there is one). */
export const ContentRecordDetail = ContentRecord.extend({
  /** The version whose content this is: the draft, else the live version. */
  versionId: zId,
  versionNo: z.number().int(),
  /** The draft's revision, which update, publish, schedule and a request carry; null without a draft. */
  revision: zRevision.nullable(),
  content: RecordContent,
});
export type ContentRecordDetail = z.infer<typeof ContentRecordDetail>;

/**
 * A record kind, as a piece or a product declares it (plain TypeScript; the server builds its
 * content kind from it: `contentKinds.add({ [kind]: { schema: recordSchema(def) } })`).
 */
export interface RecordKindDef {
  /** e.g. `doc`, `post`, `page`, or a product's `case_study`. */
  kind: string;
  layout: Layout;
  /** Its own fields; every one optional or with a default, so adding one never breaks a record. */
  fields: Readonly<Record<string, z.ZodType>>;
  /** Block types its bodies may use; omitted, every block the release knows. */
  blocks?: readonly string[];
  /** A path prefix its records live under (`/docs`, `/blog`); omitted, any free path. */
  pathPrefix?: string;
  /** Whether its records appear in the sitemap, search and `llms.txt` (default true). */
  listed?: boolean;
  /** Whether it has an RSS feed of its published records, newest first (default false). */
  feed?: boolean;
}

/**
 * A field a product adds to a kind it doesn't own (the seam): `recordFields.add({ kind: DOC_KIND,
 * fields: { reading_time: z.number().int().optional() } })`, the kind named in full (`docs.doc`)
 * and declared by some package. Names may not clash with the kind's. The admin form, the API and
 * the renderer read it under `fields`.
 */
export interface RecordFieldsDef {
  kind: string;
  fields: Readonly<Record<string, z.ZodType>>;
}

/**
 * The schema a record kind's versions are checked by: the record's shape with the kind's own
 * fields and every added one. Blocks are checked apart, by `checkBody`, since that needs the
 * release's definitions.
 */
export function recordSchema(
  kind: Pick<RecordKindDef, 'fields' | 'pathPrefix'>,
  added: readonly RecordFieldsDef[] = [],
) {
  const fields = Object.assign({}, kind.fields, ...added.map((a) => a.fields));
  const prefix = kind.pathPrefix;
  return RecordContent.extend({
    fields: z.object(fields).strict(),
    path: prefix
      ? zPath.refine((p) => p === prefix || p.startsWith(`${prefix}/`), {
          message: `a path under ${prefix}`,
        })
      : zPath,
  });
}
