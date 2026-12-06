// Through the server: a pseudo-locale asked for pseudo-localizes the words served back outside
// production, never the request's own language, and a production server answers it in English.
// A production env can't start on the test services (its secrets must not be example values),
// so the production server is a test one given the translator production builds (`pseudo: false`).
import { route } from '@buffcore/contracts';
import { createI18n, pseudoLocalize } from '@buffcore/i18n';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineModule, handle } from './module.ts';
import { createTestApp, type TestApp } from './testing.ts';

const say = route({
  name: 'get_say',
  method: 'GET',
  path: '/v1/say',
  access: 'public',
  response: z.object({ locale: z.string(), word: z.string() }),
});
const sayModule = defineModule({
  key: 'say',
  description: 'Says a word in the request’s language.',
  routes: [
    handle(say, async (_input, ctx) => ({
      locale: ctx.locale,
      word: ctx.t('core.errors.notFound'),
    })),
  ],
});
const ENGLISH = "We couldn't find that.";

describe('a pseudo-locale through the server', () => {
  let test: TestApp;
  let production: TestApp;
  const ask = (app: TestApp) =>
    app.server.inject({ url: '/v1/say', headers: { 'accept-language': 'en-XA' } });

  beforeAll(async () => {
    test = await createTestApp({ modules: [sayModule] });
    production = await createTestApp({ modules: [sayModule] });
    Object.assign(production.app, { i18n: createI18n({ pseudo: false }) });
  });
  afterAll(async () => {
    await test?.close();
    await production?.close();
  });

  it('pseudo-localizes the words outside production, keeping the real language', async () => {
    expect((await ask(test)).json()).toEqual({
      locale: 'en',
      word: pseudoLocalize(ENGLISH, 'en-XA'),
    });
  });

  it('answers in English in production', async () => {
    const res = await ask(production);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ locale: 'en', word: ENGLISH });
  });
});
