import type { Provider } from './providers/index.ts';

/** What a model can do beyond writing text: call tools, write typed output, search the web. */
export type ModelSupport = 'tools' | 'output' | 'search';

/** A model BuffCore knows, by provider: its pinned name, its list prices and what it can do. */
export interface CatalogModel {
  provider: Provider;
  /** The pinned name a profile's candidate uses. */
  model: string;
  /** USD per million tokens: the provider's standard list price for short prompts. */
  prices: { input: number; output: number };
  supports: readonly ModelSupport[];
}

/**
 * The model catalog across providers (data, updated at each release; checked 2026-10-12). A row's
 * cost uses the product's `prices` first, then these. `search` is listed only where the provider's
 * documentation says the model has it.
 * - Anthropic: Claude Haiku 5.5's price holds for prompts up to 100K tokens.
 * - Google Vertex AI: Gemini 3.6 and 3.8 Flash are at their introductory price until 2026-12-31;
 *   it doubles on 2027-01-01.
 */
export const MODELS: readonly CatalogModel[] = [
  {
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    prices: { input: 0.1, output: 0.5 },
    supports: ['tools', 'output'],
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    prices: { input: 2, output: 10 },
    supports: ['tools', 'output', 'search'],
  },
  {
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    prices: { input: 4, output: 20 },
    supports: ['tools', 'output', 'search'],
  },
  {
    provider: 'openai',
    model: 'gpt-6-luna',
    prices: { input: 0.1, output: 0.5 },
    supports: ['tools', 'output', 'search'],
  },
  {
    provider: 'openai',
    model: 'gpt-6.1-sol',
    prices: { input: 2, output: 10 },
    supports: ['tools', 'output', 'search'],
  },
  {
    provider: 'openai',
    model: 'gpt-5-mini-2025-08-07',
    prices: { input: 0.25, output: 2 },
    supports: ['tools', 'output'],
  },
  {
    provider: 'google-vertex',
    model: 'gemini-3.5-flash-lite',
    prices: { input: 0.3, output: 2.5 },
    supports: ['tools', 'output', 'search'],
  },
  {
    provider: 'google-vertex',
    model: 'gemini-3.6-flash',
    prices: { input: 0.75, output: 3.75 },
    supports: ['tools', 'output', 'search'],
  },
  {
    provider: 'google-vertex',
    model: 'gemini-3.8-flash',
    prices: { input: 0.75, output: 3.75 },
    supports: ['tools', 'output', 'search'],
  },
];

/** A model's list prices from the catalog, or nothing when BuffCore doesn't know it. */
export const catalogPrices = (
  provider: string,
  model: string,
): CatalogModel['prices'] | undefined =>
  MODELS.find((m) => m.provider === provider && m.model === model)?.prices;
