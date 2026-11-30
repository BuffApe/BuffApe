import type { CoreEnv } from '@buffcore/config';
import type { LanguageModel } from 'ai';
import { AiUnavailable } from '../call.ts';
import { anthropic } from './anthropic.ts';
import { googleVertex } from './google-vertex.ts';
import { openai } from './openai.ts';

/**
 * A provider BuffCore calls directly, with the product's own credentials: BuffCore is the gateway, and
 * no third-party router sits in between. Every call reports the model that served it through the AI
 * SDK, the same way for each provider; none of these report a cost, so the product's prices count,
 * else the model catalog's.
 */
export interface AiProvider<K extends string = string> {
  /** The name a profile and a class use. */
  key: K;
  /** The env variables that hold its credentials: any one group, with every variable in it set. */
  credentials: readonly (readonly (keyof CoreEnv)[])[];
  /**
   * The AI SDK model for a pinned model name, from the app's env. An SDK reads `process.env` for a
   * key or an address it isn't given, so each passes its own.
   */
  model(env: CoreEnv, name: string): LanguageModel;
}

const BUILT = [anthropic, googleVertex, openai] as const;

export type Provider = (typeof BUILT)[number]['key'];

/** The providers a profile may name, each called directly. */
export const PROVIDERS: readonly Provider[] = BUILT.map((p) => p.key);

/** The provider a profile names, or nothing when BuffCore hasn't built it (e.g. an old row's). */
export const findProvider = (key: string): AiProvider | undefined =>
  BUILT.find((p) => p.key === key);

/** What to set when a provider's credentials are missing, naming its env variables; nothing when set. */
export function missingCredentials(env: CoreEnv, provider: AiProvider): string | undefined {
  if (provider.credentials.some((group) => group.every((name) => env[name]))) return undefined;
  const names = provider.credentials.map((group) => group.join(' and ')).join(', or ');
  return `no credentials for ${provider.key}: set ${names}`;
}

/** The model a profile names, from its provider. One not built, or without credentials, is refused. */
export function modelFor(env: CoreEnv, spec: { provider: string; model: string }): LanguageModel {
  const provider = findProvider(spec.provider);
  if (!provider) throw new AiUnavailable(`the ${spec.provider} provider is not built yet`);
  const missing = missingCredentials(env, provider);
  if (missing) throw new AiUnavailable(missing);
  return provider.model(env, spec.model);
}
