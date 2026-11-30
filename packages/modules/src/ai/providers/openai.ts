import { createOpenAI } from '@ai-sdk/openai';
import { defaultSettingsMiddleware, wrapLanguageModel } from 'ai';
import { providerFetch } from './fetch.ts';
import type { AiProvider } from './index.ts';

/**
 * OpenAI's API (the Responses API), with the product's API key. OpenAI keeps each response for
 * later retrieval unless told not to; BuffCore never reads one back, so it sends `store: false`.
 */
export const openai: AiProvider<'openai'> = {
  key: 'openai',
  credentials: [['OPENAI_API_KEY']],
  model: (env, name) =>
    wrapLanguageModel({
      model: createOpenAI({
        apiKey: env.OPENAI_API_KEY ?? '',
        baseURL: 'https://api.openai.com/v1',
        fetch: providerFetch,
      })(name),
      middleware: defaultSettingsMiddleware({
        settings: { providerOptions: { openai: { store: false } } },
      }),
    }),
};
