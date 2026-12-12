import type { GenerationRun as RunView } from '@buffcore/contracts/generation';
import type { EntityManager, InferEntity } from '@buffcore/db';
import { baseLanguage } from '@buffcore/i18n';
import { type App, type Ctx, enqueue, notFound, type PurposeDef } from '@buffcore/server';
import { z } from 'zod';
import { AiUnavailable } from '../ai/index.ts';
import {
  addVariant,
  CATALOG_KIND,
  contentKind,
  createSet,
  findItem,
  findItems,
  findSet,
  findVersions,
  guardKind,
  holdSet,
  requireState,
} from '../content/index.ts';
import { newDisplayId } from '../shared/display-id.ts';
import { must } from '../shared/must.ts';
import { catalogChecks } from './catalog-checks.ts';
import { type GenerationKindConfig, generatedItems, generationConfig } from './config.ts';
import { GenerationRun } from './entities.ts';
import { humanTranslationOnly, setNotTranslatable } from './errors.ts';
import type { RunItem } from './generate.ts';
import en from './locales/en.ts';
import { getRun, RUN_JOB } from './runs.ts';
import { termsUsed, translationChecks } from './translation-checks.ts';

/**
 * Translation runs: a published set becomes a set in another language through the same flow as a
 * generation run. BuffCore's `i18n.translate` writes each item's draft as a language variant of
 * its source; BuffCore's translation checks and the kind's own run, then AI QA in that language;
 * a failed try is translated again with its reasons, at most twice; the set goes to review.
 */

export const TRANSLATE_PURPOSE = 'i18n.translate';

/** What a translation run's purpose reads (and AI QA reads as the run's `request`). */
interface TranslationInput {
  kind: string;
  from: string;
  to: string;
  /** The source items: each one's live content, by key. */
  items: { key: string; content: Record<string, unknown> }[];
  /** The glossary's terms these items use: term → its approved translation. */
  glossary: Record<string, string>;
}

/** What a translation run's steps need beside a generation run's. */
export interface Translation {
  /** The item each key translates. */
  sourceItemIds: ReadonlyMap<string, string>;
  /** BuffCore's translation checks on one try. */
  checks(ctx: Ctx, item: RunItem): Record<string, string | null>;
}

const INSTRUCTIONS = `Translate an app's content items from the language \`from\` into \`to\`.
Each item's content is JSON. Translate only the words people read; keep every key, list, number, true or false exactly as it is.
Keep placeholders exactly: {name} stays {name}; in {count, plural, one {...} other {...}} or a select, translate only the words inside the branches, never the argument names or keywords; keep # as it is.
Use the glossary's approved translation for each of its terms.
Write as a native speaker would for the same readers, in the same tone, at about the same length.
Answer every item with its key. With \`redo\`, translate only that item again and fix every reason given.`;

/**
 * The `i18n.translate` purpose, in AI QA's class (both read only the content). Its starting
 * profile is the product's, in `aiModule({ profiles })`.
 */
export function translatePurpose(cls: string): PurposeDef {
  return {
    key: TRANSLATE_PURPOSE,
    class: cls,
    kind: 'call',
    description: en['generation.switches.i18n.translate'],
    instructions: { v1: INSTRUCTIONS },
    output: generatedItems(z.record(z.string(), z.unknown())),
  };
}

/** The glossary's terms for a language (or its base language, e.g. `es` for `es-US`). */
function glossaryFor(app: App, locale: string): Readonly<Record<string, string>> {
  const glossary = generationConfig(app).glossary ?? {};
  return glossary[locale] ?? glossary[baseLanguage(locale)] ?? {};
}

/** A published set's items, each with its live content: one kind and one language, or refused. */
async function sourceOf(em: EntityManager, setId: string) {
  const set = await findSet(em, { id: setId });
  if (!set) throw notFound();
  requireState(set, 'published');
  const versions = await findVersions(em, { setId }, { fields: ['itemId'] });
  const items = await findItems(
    em,
    { id: { $in: versions.map((v) => v.itemId) }, liveVersionId: { $ne: null } },
    { orderBy: { key: 'asc' } },
  );
  const kinds = new Set(items.map((i) => i.kind));
  const locales = new Set(items.map((i) => i.locale));
  if (kinds.size !== 1 || locales.size !== 1) throw setNotTranslatable;
  const live = await findVersions(em, {
    id: { $in: items.map((i) => i.liveVersionId as string) },
  });
  const content = new Map(live.map((v) => [v.id, v.content]));
  return {
    set,
    kind: items[0]?.kind ?? '',
    from: items[0]?.locale ?? '',
    items: items.map((i) => ({ key: i.key, content: content.get(i.liveVersionId ?? '') ?? {} })),
  };
}

/** What a translation run translates: items of one kind in one language, each with its content. */
export interface TranslationSource {
  /** The kind of set the translation's set is (its source set's). */
  setKind: string;
  kind: string;
  from: string;
  items: { key: string; content: Record<string, unknown> }[];
}

/**
 * Start translating these items into `locale`: a new set in that language, held while the run
 * works, and the run's job on the worker. A kind only people translate is refused, as is a
 * language the app doesn't offer or the source's own.
 */
export async function startTranslationRun(
  ctx: Ctx,
  source: TranslationSource,
  body: { locale: string; title: string },
): Promise<RunView> {
  // A kind another package writes makes its language variants through its own actions.
  guardKind(ctx, source.kind, 'create');
  if (contentKind(ctx.app, source.kind)?.humanTranslationOnly) throw humanTranslationOnly;
  const to = body.locale;
  if (to === source.from || !ctx.app.product.locales.includes(to)) throw setNotTranslatable;
  const input: TranslationInput = {
    kind: source.kind,
    from: source.from,
    to,
    items: source.items,
    glossary: { ...termsUsed(source.items, glossaryFor(ctx.app, to)) },
  };
  const runId = await ctx.em.transactional(async (em) => {
    const tx = { ...ctx, em };
    const set = await createSet(tx, { kind: source.setKind, title: body.title, locale: to });
    await holdSet(tx, set.id);
    const run = em.create(GenerationRun, {
      displayId: await newDisplayId(em, GenerationRun, 'GR'),
      kind: source.kind,
      purpose: TRANSLATE_PURPOSE,
      setId: set.id,
      input: { ...input },
      estimateMicroUsd: null,
      startedBy: ctx.actor?.id ?? 'system',
    });
    await em.flush();
    return run.id;
  });
  await enqueue(ctx, RUN_JOB, { runId }, { key: runId });
  return getRun(ctx, runId);
}

/** Start translating a published set into `locale` (`startTranslationRun`). */
export async function startTranslation(
  ctx: Ctx,
  setId: string,
  body: { locale: string; title: string },
): Promise<RunView> {
  const { set, ...source } = await sourceOf(ctx.em, setId);
  return startTranslationRun(ctx, { ...source, setKind: set.kind }, body);
}

/** A translation run's kind as its job runs it: `i18n.translate`, with the kind's QA tools. */
export function translationKind(app: App, kind: string): GenerationKindConfig {
  const qaTools = generationConfig(app).kinds[kind]?.qaTools;
  return { purpose: TRANSLATE_PURPOSE, input: z.unknown(), ...(qaTools ? { qaTools } : {}) };
}

/** What a translation run's job needs: the items it translates and BuffCore's checks. */
export async function translationOf(
  em: EntityManager,
  run: InferEntity<typeof GenerationRun>,
): Promise<Translation> {
  const input = run.input as unknown as TranslationInput;
  const sources = await findItems(
    em,
    { kind: input.kind, locale: input.from, key: { $in: input.items.map((i) => i.key) } },
    { fields: ['key'] },
  );
  const sourceOfKey = new Map(input.items.map((i) => [i.key, i.content]));
  return {
    sourceItemIds: new Map(sources.map((s) => [s.key, s.id])),
    checks: (ctx, item) => {
      const source = sourceOfKey.get(item.key);
      const translated = item.content;
      return {
        ...translationChecks(ctx.t, ctx.locale, {
          source,
          translated,
          to: input.to,
          glossary: input.glossary,
        }),
        ...(input.kind === CATALOG_KIND ? catalogChecks(ctx.t, { source, translated }) : {}),
      };
    },
  };
}

/**
 * The language variant a translated key is written to, made from its source item when it doesn't
 * exist yet. A key the run doesn't translate is refused: the AI answered something else.
 */
export async function translatedItem(
  ctx: Ctx,
  translation: Translation,
  item: { kind: string; key: string; locale: string },
) {
  const sourceItemId = translation.sourceItemIds.get(item.key);
  if (!sourceItemId) {
    throw new AiUnavailable(`${TRANSLATE_PURPOSE}: "${item.key}" is not in the set it translates`);
  }
  const existing = await findItem(ctx.em, item);
  if (existing) return existing;
  await addVariant(ctx, sourceItemId, item.locale);
  return must(findItem(ctx.em, item), 'The new variant');
}
