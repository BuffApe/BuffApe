import { createVertex } from '@ai-sdk/google-vertex';
import { providerFetch } from './fetch.ts';
import type { AiProvider } from './index.ts';

/**
 * Google Vertex AI: an express-mode API key, or a project (and location) with Google's Application
 * Default Credentials (`GOOGLE_APPLICATION_CREDENTIALS` or `gcloud auth`).
 */
export const googleVertex: AiProvider<'google-vertex'> = {
  key: 'google-vertex',
  credentials: [['GOOGLE_VERTEX_API_KEY'], ['GOOGLE_VERTEX_PROJECT']],
  model(env, name) {
    const { GOOGLE_VERTEX_API_KEY: apiKey, GOOGLE_VERTEX_PROJECT, GOOGLE_VERTEX_LOCATION } = env;
    const vertex = apiKey
      ? createVertex({ apiKey, fetch: providerFetch })
      : createVertex({
          ...(GOOGLE_VERTEX_PROJECT ? { project: GOOGLE_VERTEX_PROJECT } : {}),
          location: GOOGLE_VERTEX_LOCATION,
          fetch: providerFetch,
        });
    return vertex(name);
  },
};
