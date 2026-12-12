// The editor's own routes: a record's draft as its page (the caller's actor as a preview, which
// only reads and never through a public path), and what the editor needs from this release.
import type { BlockDefinition } from '@buffcore/contracts/content';
import { type Ctx, handle } from '@buffcore/server';
import { z } from 'zod';
import { blocksOf } from '../../blocks/registry.ts';
import { recordKinds } from '../../records/kinds.ts';
import { previewRecord } from '../../render/page.ts';
import * as c from './contract.ts';

/** The rendered page has no script of its own; this keeps it so wherever the console opens it. */
const NO_SCRIPTS = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`;

export async function previewHtml(ctx: Ctx, itemId: string): Promise<{ html: string }> {
  const actor = ctx.actor && { ...ctx.actor, preview: {} };
  const page = await previewRecord({ ...ctx, actor }, itemId);
  return { html: page.html.replace(/<head>/i, `<head>${NO_SCRIPTS}`) };
}

/** A block may name its picker group's label key (`group`) beside its definition. */
type Grouped = BlockDefinition & { group?: string };

/** A settings schema as JSON Schema, or null when it can't be written so (the form then has none). */
export function jsonSchema(def: BlockDefinition): Record<string, unknown> | null {
  try {
    return z.toJSONSchema(def.settings, { io: 'input' }) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function editorSetup(ctx: Ctx): z.infer<typeof c.getEditor.response> {
  const kinds = [...recordKinds.entries(ctx.app).values()].map((k) => ({
    kind: k.kind,
    pathPrefix: k.pathPrefix ?? null,
    blocks: k.blocks ? [...k.blocks] : null,
  }));
  const blocks = [...blocksOf(ctx.app).values()].map((def: Grouped) => ({
    type: def.type,
    version: def.version,
    labelKey: def.labelKey ?? null,
    groupKey: def.group ?? null,
    settings: jsonSchema(def),
  }));
  return { kinds, blocks };
}

export const previewRoutes = [
  handle(c.previewRecord, ({ params }, ctx) => previewHtml(ctx, params.itemId)),
  handle(c.getEditor, async (_input, ctx) => editorSetup(ctx)),
];
