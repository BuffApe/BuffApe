// "Start a draft from this": the studio makes a draft from a template on this computer's
// development data and opens it in the console's editor. The draft is an ordinary one, written
// through `createFromTemplate`, at the first free path under its kind (`/blog/post-draft`,
// `/blog/post-draft-2`, …). Nothing publishes.
import { AppError, type Ctx } from '@buffcore/server';
import { recordKindOf } from '../records/kinds.ts';
import { createFromTemplate, pageTemplates, templateUnknown } from '../seams/templates.ts';
import { localeOf } from './owners.ts';

const TRIES = 20;

export async function startDraft(ctx: Ctx, key: string): Promise<{ itemId: string; path: string }> {
  const def = pageTemplates.entries(ctx.app).get(key);
  if (!def) throw templateUnknown;
  const locale = localeOf(ctx.app);
  const title = ctx.app.i18n.forLocale(locale)(def.label);
  const name = key
    .slice(key.indexOf('.') + 1)
    .replace(/[^a-z0-9]+/gi, '-')
    .toLowerCase();
  const base = `${recordKindOf(ctx.app, def.kind).pathPrefix ?? ''}/${name}-draft`;
  for (let n = 1; ; n++) {
    const path = n === 1 ? base : `${base}-${n}`;
    try {
      const made = await createFromTemplate(ctx, key, { locale, title, path });
      return { itemId: made.itemId, path };
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'path_taken' || n >= TRIES) throw error;
    }
  }
}
