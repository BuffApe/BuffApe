import type { SignInOptions } from '@buffcore/contracts/identity';
import type { ReactNode } from 'react';

/**
 * Sign-up's bot check (Cloudflare Turnstile), as the app shows it: its widget, which appears only
 * when it needs the person to tap, and its answer, sent with sign-up. Metro never takes this file:
 * it takes `bot-check.web.tsx` on the web and `bot-check.native.tsx` on phones. Here (Node, tests)
 * there is no widget, and no answer.
 */
export interface BotCheck {
  element: ReactNode;
  /** A fresh answer, or undefined when there is no check or it gave none. */
  answer: () => Promise<string | undefined>;
}

export function useBotCheck(_check: SignInOptions['botCheck'], _baseUrl: string): BotCheck {
  return { element: null, answer: async () => undefined };
}

/** Turnstile's script, loaded only where a check is asked for. */
export const TURNSTILE_SCRIPT =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** How long an answer may take before sign-up goes on without one (and the server refuses it). */
export const ANSWER_MS = 30_000;
