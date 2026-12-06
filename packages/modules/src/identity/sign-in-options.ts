import { signInSettings } from '@buffcore/config';
import { SIGN_IN_PROVIDERS, type SignInOptions } from '@buffcore/contracts/identity';
import type { App } from '@buffcore/server';
import { storedServiceConfig } from '../ops/index.ts';
import { botCheckOf } from './bot-check.ts';
import { outsideOn } from './outside/provider.ts';

/**
 * What the app's sign-in and sign-up offer now (`GET /v1/sign-in/options`): the providers the
 * Owner turned on, Apple first, the bot check's site key, and what a leaked password meets.
 */
export async function signInOptions(app: App): Promise<SignInOptions> {
  const on = await Promise.all(SIGN_IN_PROVIDERS.map((p) => storedServiceConfig({ app }, p)));
  const check = botCheckOf(app);
  return {
    providers: SIGN_IN_PROVIDERS.filter((_, i) => on[i] !== null),
    outside: (await outsideOn(app)) as SignInOptions['outside'] & string[],
    botCheck: check ? { kind: check.kind, siteKey: check.siteKey } : null,
    leakedPasswords: signInSettings(app.product).leakedPasswords,
  };
}
