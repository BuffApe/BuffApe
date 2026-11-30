import { zKey } from '@buffcore/contracts/content';
import type { App, ModuleManifest } from '@buffcore/server';
import { z } from 'zod';
import type { AiTool } from '../ai/index.ts';

/** One content kind a run generates. */
export interface GenerationKindConfig {
  /** The `call` or `agent` purpose that generates its items, e.g. `content.generate.tip`. */
  purpose: string;
  /** The schema a run's input is checked against, when it starts. */
  input: z.ZodType;
  /** The product's tools the purpose may call while it generates. */
  tools?: Readonly<Record<string, AiTool>>;
  /**
   * The product's tools AI QA may call on this kind's items, besides BuffCore's `read_live` (e.g. a
   * simulation that runs an item through the product's real runtime).
   */
  qaTools?: Readonly<Record<string, AiTool>>;
}

/**
 * What a product sets about generation, passed where the app is composed:
 * `buffcoreModules(product, { generation })`.
 */
export interface GenerationConfig {
  /**
   * Content kind → the purpose that generates its items (`content.generate.<kind>`), the schema a
   * run's input is checked against, and the tools the purpose may call.
   */
  kinds: Record<string, GenerationKindConfig>;
  /**
   * AI QA (`content.qa`, an agent): the purpose class its calls are in, and its instructions by
   * version, which are the product's QA playbook (what to check, in plain words). Its starting
   * profile is the product's, in `aiModule({ profiles })`.
   */
  qa: { class: string; instructions: Readonly<Record<string, string>> };
  /**
   * The product's terms per language, for AI translation (`i18n.translate`) and its glossary
   * check: language → term in the source language → its approved translation, e.g.
   * `{ es: { 'times table': 'tabla de multiplicar' } }`.
   */
  glossary?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/**
 * The output schema of a generate purpose: `{ items: [{ key, content }] }`, each item's content
 * read by the kind's schema. `output: generatedItems(tipSchema)`.
 */
export function generatedItems<S extends z.ZodType>(content: S) {
  return z.object({ items: z.array(z.object({ key: zKey, content })) });
}

/** What a generate purpose answers. */
export interface GeneratedItems {
  items: { key: string; content: Record<string, unknown> }[];
}

const configs = new WeakMap<ModuleManifest, GenerationConfig>();

export function setGenerationConfig(manifest: ModuleManifest, config: GenerationConfig): void {
  configs.set(manifest, config);
}

/** The product's generation configuration; throws when the `generation` feature is off. */
export function generationConfig(app: App): GenerationConfig {
  const manifest = app.modules.find((m) => m.key === 'generation');
  const config = manifest && configs.get(manifest);
  if (!config) throw new Error('The generation feature is not turned on');
  return config;
}
