import { createAnthropic } from '@ai-sdk/anthropic';
import { providerFetch } from './fetch.ts';
import type { AiProvider } from './index.ts';

/** Anthropic's API, with the product's API key. */
export const anthropic: AiProvider<'anthropic'> = {
  key: 'anthropic',
  credentials: [['ANTHROPIC_API_KEY']],
  model: (env, name) =>
    createAnthropic({
      apiKey: env.ANTHROPIC_API_KEY ?? '',
      baseURL: 'https://api.anthropic.com/v1',
      fetch: providerFetch,
    })(name),
};
