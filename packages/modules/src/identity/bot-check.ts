import { type App, AppError } from '@buffcore/server';

/**
 * The bot check sign-up asks for: the app shows its widget with `siteKey`, and the server asks the
 * provider whether the widget's answer came from a person. Cloudflare Turnstile today; another
 * provider is another value of this shape.
 */
export interface BotCheck {
  kind: 'turnstile';
  siteKey: string;
  passes(app: App, answer: string): Promise<boolean>;
}

/** Cloudflare's published test keys: the widget and the check always pass (development). */
export const TURNSTILE_TEST_KEYS = {
  siteKey: '1x00000000000000000000AA',
  secretKey: '1x0000000000000000000000000000000AA',
};

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Turnstile: each answer is checked once with Cloudflare, through the server's outbound HTTP. */
export function turnstile(keys: { siteKey: string; secretKey: string }): BotCheck {
  return {
    kind: 'turnstile',
    siteKey: keys.siteKey,
    async passes(app, answer) {
      const res = await app.http.request({
        method: 'POST',
        url: TURNSTILE_VERIFY_URL,
        body: { secret: keys.secretKey, response: answer },
        retries: 1,
      });
      return res.status === 200 && res.json<{ success?: unknown }>().success === true;
    },
  };
}

/**
 * The product's bot check: Turnstile with its keys (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`),
 * or Cloudflare's test keys in development when they are unset; none otherwise (staging, tests).
 * Production never runs without them: its environment check refuses to start (`@buffcore/config`).
 */
export function botCheckOf(app: Pick<App, 'env'>): BotCheck | null {
  const { TURNSTILE_SITE_KEY: siteKey, TURNSTILE_SECRET_KEY: secretKey } = app.env;
  if (siteKey && secretKey) return turnstile({ siteKey, secretKey });
  return app.env.APE_ENV === 'development' ? turnstile(TURNSTILE_TEST_KEYS) : null;
}

export const botCheckFailed = new AppError({
  code: 'bot_check_failed',
  status: 400,
  messageKey: 'identity.errors.botCheckFailed',
});

/**
 * Refuse unless the bot check, when there is one, passes. A check that can't reach its provider
 * refuses too: a bot must never pass for want of an answer.
 */
export async function requireHuman(app: App, answer: string | undefined): Promise<void> {
  const check = botCheckOf(app);
  if (!check) return;
  const passed = answer
    ? await check.passes(app, answer).catch((error: unknown) => {
        app.log.warn({ error: { message: String(error) } }, 'bot check unreachable');
        return false;
      })
    : false;
  if (!passed) throw botCheckFailed;
}
