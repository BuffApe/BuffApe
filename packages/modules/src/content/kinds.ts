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
  schema: z.ZodType;
  description?: string;
  checks?: Readonly<Record<string, ContentCheck>>;
  /** Translated only by people: AI translation refuses it (e.g. `legal`). */
  humanTranslationOnly?: boolean;
}

/**
 * The content kinds, content's registry: a package adds its own with `contentKinds.add({ … })` in
 * `contributes`. A kind has one owner.
 */
export const contentKinds = registry<ContentKindDef>('content.kinds');

/** A content kind in the composition, or undefined. */
export const contentKind = (app: App, kind: string): ContentKindDef | undefined =>
  contentKinds.entries(app).get(kind);

/**
 * The content as its kind's schema reads it. Unknown kinds are refused; content that doesn't
 * fit is the usual validation error, with field paths under `body/content` and messages in the
 * caller's language.
 */
export function checkContent(ctx: Ctx, kind: string, content: Content): Content {
  const declared = contentKind(ctx.app, kind);
  if (!declared) throw kindUnknown;
  const result = declared.schema.safeParse(content, { error: validationErrors(ctx.locale) });
  if (result.success) return result.data as Content;
  throw new AppError('validation_failed', {
    issues: result.error.issues.map((issue) => ({
      path: ['body', 'content', ...issue.path.map(String)].join('/'),
      message: issue.message,
    })),
  });
}
