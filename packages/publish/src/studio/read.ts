// The studio's read of a product's content: its pieces, kinds, blocks drawn with sample content
// by their real renderers (with their live usage and, when a block's code is ahead of the stored
// data, the deploy check's verdict), and templates drawn as page previews. It reads the
// composition's registries and the database the studio is given (this computer's development
// data); it writes nothing, except the starter drafts on the first read (`starters.ts`).
import type { Body } from '@buffcore/contracts/content';
import type { App, Ctx } from '@buffcore/server';
import { currentBody } from '../blocks/check.ts';
import { blockDefinitions, blocksOf } from '../blocks/registry.ts';
import { recordKinds } from '../records/kinds.ts';
import { renderBody, rendererCss } from '../render/blocks.ts';
import { FRAME_CSS } from '../render/styles.ts';
import { pageTemplates } from '../seams/templates.ts';
import { blockChanges } from './change.ts';
import { studioKinds, studioRoles } from './kinds.ts';
import { localeOf, piecesOf } from './owners.ts';
import { sampleOf } from './samples.ts';
import { makeStarters } from './starters.ts';
import type { StudioBlock, StudioContent, StudioPiece, StudioTemplate, Usage } from './types.ts';
import { blockUsage, kindUsage, olderBlocks } from './usage.ts';

const NONE: Usage = { live: 0, drafts: 0 };

/** A body drawn by the renderers, without media (a picture with no file draws nothing). */
export function drawn(ctx: Ctx, body: unknown): string | null {
  const markup = renderBody(ctx.app, ctx.log, currentBody(ctx.app, body) as Body, {
    anchors: new Map(),
    mediaUrl: () => null,
  }).html;
  return markup || null;
}

async function studioBlocks(ctx: Ctx, kinds: readonly string[]): Promise<StudioBlock[]> {
  const defs = blocksOf(ctx.app);
  const current = new Map([...defs].map(([type, def]) => [type, def.version]));
  const pieceOf = piecesOf(ctx.app, blockDefinitions.name);
  const usage = await blockUsage(ctx, kinds);
  const changes = await blockChanges(ctx, await olderBlocks(ctx, kinds, current), current);
  const t = ctx.app.i18n.forLocale(localeOf(ctx.app));
  return [...defs.values()].map((def) => {
    const sample = sampleOf(def);
    const change = changes.get(def.type);
    return {
      type: def.type,
      piece: pieceOf(def.type),
      version: def.version,
      // The piece's own name for it, from its catalog; the studio's catalog doesn't hold it.
      ...(def.labelKey ? { labelKey: def.labelKey, label: t(def.labelKey) } : {}),
      html: sample
        ? drawn(ctx, [{ type: def.type, version: def.version, settings: sample }])
        : null,
      usage: usage.get(def.type) ?? NONE,
      ...(change ? { change } : {}),
    };
  });
}

function studioTemplates(ctx: Ctx): StudioTemplate[] {
  const pieceOf = piecesOf(ctx.app, pageTemplates.name);
  const t = ctx.app.i18n.forLocale(localeOf(ctx.app));
  return [...pageTemplates.entries(ctx.app)].map(([key, def]) => ({
    key,
    kind: def.kind,
    piece: pieceOf(key),
    label: t(def.label),
    blocks: def.body.length,
    html: drawn(ctx, def.body) ?? '',
  }));
}

/** The pieces in composition order: every package that brings a kind, a block or a template. */
function studioPieces(
  app: App,
  content: Pick<StudioContent, 'kinds' | 'blocks' | 'templates'>,
): StudioPiece[] {
  const keys = new Set([
    'publish',
    ...[content.kinds, content.blocks, content.templates].flat().map((x) => x.piece),
  ]);
  return app.modules
    .filter((m) => keys.has(m.key))
    .map(({ key }) => {
      const kinds = content.kinds.filter((k) => k.piece === key);
      return {
        key,
        kinds: kinds.map((k) => k.kind),
        blocks: content.blocks.filter((b) => b.piece === key).length,
        templates: content.templates.filter((x) => x.piece === key).length,
        usage: kinds.reduce(
          (sum, k) => ({ live: sum.live + k.usage.live, drafts: sum.drafts + k.usage.drafts }),
          NONE,
        ),
      };
    });
}

/**
 * The Content place's read. On the first read with a piece in (this computer's first run of it),
 * that piece's starter drafts are made from its templates, once (`makeStarters`).
 */
export async function readStudio(ctx: Ctx): Promise<StudioContent> {
  const starters = await makeStarters(ctx);
  const kindKeys = [...recordKinds.entries(ctx.app).keys()];
  const kinds = studioKinds(ctx.app, await kindUsage(ctx, kindKeys));
  const blocks = await studioBlocks(ctx, kindKeys);
  const templates = studioTemplates(ctx);
  return {
    pieces: studioPieces(ctx.app, { kinds, blocks, templates }),
    kinds,
    roles: studioRoles(),
    blocks,
    templates,
    css: `${FRAME_CSS}\n${rendererCss(ctx.app)}`,
    starters,
  };
}
