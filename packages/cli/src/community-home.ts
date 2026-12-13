import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { updateState } from './community-state.ts';

/**
 * The project's home (contract 1) and the builders' letter (contract 2). The home is
 * `@buffcore/cli`'s `homepage`; `APE_COMMUNITY_URL` overrides it, and set empty it turns off every
 * piece that talks to the home (the heart, the flag, the letter, usage sharing). Only this
 * computer's `ape` sends to it, never the studio's page.
 */

const cli = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  displayName?: string;
  homepage?: string;
  repository?: { url?: string } | string;
};

/** The home without a trailing slash, or null when it is turned off. */
export function communityHome(env: NodeJS.ProcessEnv = process.env): string | null {
  const home = env.APE_COMMUNITY_URL ?? cli.homepage ?? '';
  return home.trim().replace(/\/+$/, '') || null;
}

/** The repository's web address, from the package's `repository` field (without `git+` and `.git`). */
export function repositoryUrl(): string | null {
  const url = typeof cli.repository === 'string' ? cli.repository : cli.repository?.url;
  if (!url) return null;
  const web = url.replace(/^git\+/, '').replace(/\.git$/, '');
  return /^https:\/\//.test(web) ? web : null;
}

/** The public name the terminal lines use. */
export const projectName = () => cli.displayName ?? 'BuffCore';

/** Who asked: a person typing `ape`, or an agent (`APE_SURFACE=agent`, set in the agent's settings). */
export const surfaceOf = (env: NodeJS.ProcessEnv = process.env) =>
  env.APE_SURFACE === 'agent' ? ('agent' as const) : ('terminal' as const);

export const letterEmail = z.email().max(254);
export type LetterSource = 'studio' | 'terminal' | 'agent';
export type LetterResult = 'sent' | 'off' | 'failed';

export interface LetterOptions {
  env?: NodeJS.ProcessEnv;
  /** The config folder holding the local state (`configHome()` when absent). */
  home?: string;
  fetch?: typeof globalThis.fetch;
}

/**
 * The person's sign-up: `POST <home>/api/letter` (contract 2), then the local state remembers it so
 * the heart and the terminal stop asking. The home always answers 202 and sends the confirmation
 * email itself; anything else, or no answer within 5 s, is `failed` and nothing is recorded.
 */
export async function signUp(
  email: string,
  source: LetterSource,
  locale: string,
  { env = process.env, home, fetch = globalThis.fetch }: LetterOptions = {},
): Promise<LetterResult> {
  const site = communityHome(env);
  if (!site) return 'off';
  try {
    const res = await fetch(`${site}/api/letter`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: letterEmail.parse(email), source, locale }),
      signal: AbortSignal.timeout(5000),
    });
    if (res.status !== 202) return 'failed';
  } catch {
    return 'failed';
  }
  updateState((state) => {
    state.letter = 'sent';
  }, home);
  return 'sent';
}
