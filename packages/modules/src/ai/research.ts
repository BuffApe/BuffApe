import { anthropic as anthropicSdk } from '@ai-sdk/anthropic';
import { vertex } from '@ai-sdk/google-vertex';
import { openai as openaiSdk } from '@ai-sdk/openai';
import type { PurposeDef } from '@buffcore/server';
import type { TextStreamPart, ToolSet } from 'ai';
import type { CallStep } from './entities.ts';
import type { Provider } from './providers/index.ts';

/**
 * The `research` tool: the model's own web search, from the provider that runs it (Anthropic's web
 * search, Vertex AI's Google Search grounding, OpenAI's web search). No search vendor or account of
 * BuffCore's. A purpose with `research: true` gets it on every candidate; a candidate whose model
 * the catalog doesn't list with search is skipped first (`choose.ts`). The provider runs the search
 * and returns the pages it read; the pages the answer cites are kept on its step (`sources`).
 *
 * The model writes the search queries from the call's input, and they go to the provider's search
 * engine. Research is for authoring purposes: never give it personal data, and a class that
 * carries a person's data (a child-facing one) should not clear a provider for a research purpose.
 */

/** The tool's name on a step's tool calls. A product tool of the same name is replaced by it. */
export const RESEARCH = 'research';

/** At most this many searches in one step, where the provider takes a limit (Anthropic). */
const MAX_SEARCHES = 5;

/** Each provider's own search tool, for the AI SDK. */
const SEARCH: Record<Provider, () => ToolSet> = {
  anthropic: () => ({
    [RESEARCH]: anthropicSdk.tools.webSearch_20250305({ maxUses: MAX_SEARCHES }),
  }),
  'google-vertex': () => ({ [RESEARCH]: vertex.tools.googleSearch({}) }),
  // The AI SDK types this one's input as `{}`, which its `ToolSet` doesn't take; it runs the same.
  openai: () => ({ [RESEARCH]: openaiSdk.tools.webSearch({}) }) as ToolSet,
};

/** The research tool for a purpose with `research: true`, from the candidate's provider; else none. */
export function researchTools(purpose: PurposeDef, provider: string): ToolSet {
  const search = purpose.research ? SEARCH[provider as Provider] : undefined;
  return search ? search() : {};
}

/** A page the model cited, as the provider reported it: kept once on the step that cited it. */
export function cite(step: CallStep | undefined, part: TextStreamPart<ToolSet>): void {
  if (!step || part.type !== 'source' || part.sourceType !== 'url') return;
  step.sources ??= [];
  if (step.sources.some((s) => s.url === part.url)) return;
  step.sources.push({ url: part.url, ...(part.title ? { title: part.title } : {}) });
}
