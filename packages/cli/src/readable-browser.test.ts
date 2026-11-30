// The rendered-text check in Playwright's Chromium, on a tiny page: readable and unreadable text,
// a faded control, and text nobody sees. Skipped when Playwright's Chromium isn't installed.
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, openPage } from './commands/prototype/browser.ts';
import { unreadableText } from './commands/prototype/readable.ts';

const installed = await launchBrowser().then(
  (browser) => browser.close().then(() => true),
  () => false,
);

const page = `<!doctype html><html lang="en"><body style="margin:0;font:16px sans-serif">
  <p>Readable</p>
  <p style="color:#aaa">Faint</p>
  <div style="opacity:0.4"><p>Faded</p></div>
  <div style="background:#111;color:#eee"><p>Light on dark</p></div>
  <button disabled style="color:#767676;background:#fff;border:0">Disabled, 4.5:1</button>
  <button disabled style="color:#a0a0a0;background:#fff;border:0">Disabled, too pale</button>
  <h1 style="font-size:24px;font-weight:400;color:#949494">Large, 3:1</h1>
  <p aria-hidden="true" style="color:#eee">Hidden from people</p>
  <p style="position:absolute;inset-inline-start:-9999px;color:#eee">Off screen</p>
  <p style="visibility:hidden;color:#eee">Invisible</p>
  <label style="position:absolute;color:transparent" id="query-label">Search</label>
  <input aria-labelledby="query-label">
  <button style="color:transparent;background:#fff;border:0">Place order</button>
</body></html>`;

describe.skipIf(!installed)('text too faint to read, in Playwright’s Chromium', () => {
  let browser: Browser;
  // Starting and closing a browser can take a while on a busy machine.
  beforeAll(async () => {
    browser = await launchBrowser();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
  }, 60_000);

  it('finds the faint and faded text, as drawn, and nothing else', async () => {
    const tab = await openPage(browser, { width: 400, height: 600 });
    await tab.setContent(page);
    expect(await unreadableText(tab)).toEqual([
      '"Faint": 2.32:1 (needs 4.5:1), #aaaaaa on #ffffff',
      '"Faded": 2.84:1 (needs 4.5:1), #999999 on #ffffff',
      '"Disabled, too pale": 2.61:1 (needs 4.5:1), #a0a0a0 on #ffffff',
      '"Place order": 1.00:1 (needs 4.5:1), #ffffff on #ffffff',
    ]);
    await tab.context().close();
  }, 60_000);
});
