// Page templates (the seam): a named start for a record of one kind, its fields and its blocks. A
// new record made from one is an ordinary draft, written through `createRecord`, so the kind's
// fields, its allowed blocks and the block checks and upgrades all apply; a template saved at an
// older block version is upgraded as the draft is saved. Nothing is public until it publishes.
import { Body, type ContentRecordDetail, type SavedBlock } from '@buffcore/contracts/content';
import { type App, AppError, type Ctx, registry } from '@buffcore/server';
import { type CreateRecordInput, createRecord } from '../records/write.ts';

/** A page template. */
export interface PageTemplate {
  /** The record kind it starts (`page`, `doc`, or one the product declares). */
  kind: string;
  /** Its name where templates are offered: a message key in the adder's catalog. */
  label: string;
  summary?: string;
  /** Values for the kind's fields. */
  fields?: Record<string, unknown>;
  /** Its blocks, each at a version a release defined. */
  body: SavedBlock[];
}

/** The start's check: a label, and a body in the shape every saved body has (contract 1). */
export function checkTemplate(def: PageTemplate, key: string): string | undefined {
  if (!def.kind) return `template "${key}" names no kind`;
  if (!def.label) return `template "${key}" has no label`;
  const body = Body.safeParse(def.body);
  if (!body.success) return `template "${key}" has a body that isn't a list of saved blocks`;
}

/** The templates, by a key of the adder's choosing (`<key>.<name>`). */
export const pageTemplates = registry<PageTemplate>('publish.templates', {
  check: checkTemplate,
});

/** No template has this key. */
export const templateUnknown = new AppError({
  code: 'template_unknown',
  status: 404,
  messageKey: 'publish.errors.templateUnknown',
});

/** The templates for one kind, by key, in composition order. */
export const templatesFor = (app: App, kind: string): [string, PageTemplate][] =>
  [...pageTemplates.entries(app)].filter(([, def]) => def.kind === kind);

/**
 * A new record's first draft from template `key`, at the path and with the title given. It checks
 * no role and parses nothing: the caller (a route, the editor's or the studio's) checks the
 * caller may create records (`publish.create_record`'s roles) and parses its input at the edge.
 */
export async function createFromTemplate(
  ctx: Ctx,
  key: string,
  input: Pick<CreateRecordInput, 'locale' | 'sourceItemId'> & { title: string; path: string },
): Promise<ContentRecordDetail> {
  const def = pageTemplates.entries(ctx.app).get(key);
  if (!def) throw templateUnknown;
  return createRecord(ctx, {
    kind: def.kind,
    locale: input.locale,
    ...(input.sourceItemId ? { sourceItemId: input.sourceItemId } : {}),
    content: {
      title: input.title,
      path: input.path,
      ...(def.summary ? { summary: def.summary } : {}),
      fields: structuredClone(def.fields ?? {}),
      body: structuredClone(def.body),
    },
  });
}
