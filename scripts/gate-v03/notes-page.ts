// The playground's Notes screen in Chrome, signed in as the seeded member, with the live session's
// frames (by id and seq) recorded.

import type { BrowserContext, Page } from 'playwright-core';

export type Frame = { t: string; id?: string; seq?: number; sid?: string; [key: string]: unknown };

export async function openNotes(context: BrowserContext, appUrl: string) {
  // tsx names functions with a `__name` helper; the functions sent to the page need it there too.
  await context.addInitScript({ content: 'globalThis.__name = (fn) => fn;' });
  const page: Page = await context.newPage();
  page.setDefaultTimeout(120_000);
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`  [page] ${m.text().slice(0, 300)}`);
  });
  const live: Frame[] = [];
  page.on('websocket', (ws) => {
    if (!ws.url().includes('/v1/live/ws')) return;
    ws.on('framereceived', (frame) => {
      if (typeof frame.payload === 'string') live.push(JSON.parse(frame.payload) as Frame);
    });
  });
  await page.goto(appUrl);
  await page.getByLabel('Email').fill('member@example.test');
  await page.getByLabel('Password').fill('member-dev-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page
    .getByTestId('suggest-title')
    .waitFor()
    .catch(async (error: Error) => {
      const shows = await page.locator('body').innerText();
      const why = error.message.split('\n')[0];
      throw new Error(`Notes didn't open (${why}); the page shows: ${shows.slice(0, 400)}`);
    });
  return notesDriver(page, live);
}

function notesDriver(page: Page, live: Frame[]) {
  /** The title shown, as the member reads it. */
  const title = async () =>
    page.evaluate(
      () =>
        (document.querySelector('[data-testid=suggest-title-text] > :last-child') as HTMLElement)
          ?.innerText ?? '',
    );
  /** Polls `test` every 50 ms until it holds or `ms` pass; the last value either way. */
  async function until<T>(read: () => Promise<T>, test: (v: T) => boolean, ms = 60_000) {
    const end = Date.now() + ms;
    let value = await read();
    while (!test(value) && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 50));
      value = await read();
    }
    return { ok: test(value), value };
  }
  return {
    page,
    live,
    press: () => page.getByTestId('suggest-title').click(),
    title,
    /** Everything the page shows, for its notices. */
    shows: () => page.locator('body').innerText(),
    type: (value: string) => page.getByLabel('Write a note').fill(value),
    until,
  };
}

export type Notes = Awaited<ReturnType<typeof openNotes>>;
