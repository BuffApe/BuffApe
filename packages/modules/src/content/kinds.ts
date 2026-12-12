import { validationErrors } from '@buffcore/i18n';
import { type App, AppError, type ContentCheck, type Ctx, registry } from '@buffcore/server';
import type { z } from 'zod';
import { kindUnknown } from './errors.ts';

type Content = Record<string, unknown>;

/**
 * The built-in kind for an app's strings (`generation`'s `catalog` kind, which `ape i18n
 * translate` writes). Content › Translations counts strings from the catalog files, so it leaves
 * these items out of its content.
 */
export const CATALOG_KIND = 'catalog';

/**
 * A content kind a package publishes (e.g. `tip`): the schema checks each version; `checks` are
 * its code checks by short code (e.g. `{ length, no_links }`), run on every draft save.
 */
export interface ContentKindDef {
  /**
   * Checks each version. A function builds it from the composition, for a kind whose fields other
   * packages add (a record kind's, `@buffcore/publish`).
   */
  schema: z.ZodType | ((app: App) => z.ZodType);
  description?: string;
  checks?: Readonly<Record<string, ContentCheck>>;
  /**
   * Set when another package writes this kind through its own actions: content's generic create
   * (and add a language), save, publish and roll back refuse it, naming that action instead.
   */
  writtenBy?: Readonly<Record<'create' | 'update' | 'publish' | 'rollBack', string>>;
  /** Translated only by people: AI translation refuses it (e.g. `legal`). */
  humanTranslationOnly?: boolean;
  /**
   * A stored version's content as this release reads it, applied by content's generic reads (a
   * record kind brings its body's blocks to their current versions, in memory). Never writes.
   */
  read?: (app: App, content: Content) => Content;
  /**
   * Whether a live version is shown now, read by content's published read (a record kind's
   * window: a campaign page before its start or after its end). False reads as if that language
   * had nothing published: the next language along the reader's chain answers. It fails closed: a
   * `shown` that throws fails the read (500), never shows the version.
   */
  shown?: (app: App, content: Content) => boolean;
}

/**
 * The content kinds, content's registry: a package adds its own with `contentKinds.add({ … })` in
 * `contributes`. A kind has one owner.
 */
export const contentKinds = registry<ContentKindDef>('content.kinds');

/** A content kind in the composition, or undefined. */
export const contentKind = (app: App, kind: string): ContentKindDef | undefined =>
  contentKinds.entries(app).get(kind);

/** Stored content as its kind reads it now (`read`), or as stored. */
export function readContent(app: App, kind: string, content: Content): Content {
  const read = contentKind(app, kind)?.read;
  return read ? read(app, content) : content;
}

/** Whether a live version of `kind` is shown now (`shown`); true when the kind says nothing. */
export function shownNow(app: App, kind: string, content: Content): boolean {
  return contentKind(app, kind)?.shown?.(app, content) ?? true;
}

/**
 * The content as its kind's schema reads it. Unknown kinds are refused; content that doesn't
 * fit is the usual validation error, with field paths under `body/content` and messages in the
 * caller's language.
 */
export function checkContent(ctx: Ctx, kind: string, content: Content): Content {
  const declared = contentKind(ctx.app, kind);
  if (!declared) throw kindUnknown;
  const schema = typeof declared.schema === 'function' ? declared.schema(ctx.app) : declared.schema;
  const result = schema.safeParse(content, { error: validationErrors(ctx.locale) });
  if (result.success) return result.data as Content;
  throw new AppError('validation_failed', {
    issues: result.error.issues.map((issue) => ({
      path: ['body', 'content', ...issue.path.map(String)].join('/'),
      message: issue.message,
    })),
  });
}
