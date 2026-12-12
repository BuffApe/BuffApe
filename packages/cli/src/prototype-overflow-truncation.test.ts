import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { clippedText } from './commands/prototype/checks.ts';
import { measure } from './commands/prototype/measure.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

const long = 'Waits for “Write the welcome email for the spring launch and the partners”';
// A 222 px column, like a work card's.
const box = 'width:222px;font:16px sans-serif;overflow:hidden';

describe.skipIf(!chromiumInstalled)('the overflow check and text cut off on purpose', () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    browser = await launchBrowser();
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
  });

  const overflow = async (body: string) => {
    await page.setContent(
      `<!doctype html><html lang="en"><body style="margin:0">${body}</body></html>`,
    );
    return clippedText((await page.evaluate(measure)).clips, new Set());
  };

  it('leaves an ellipsis and a line clamp (numberOfLines) alone', async () => {
    expect(
      await overflow(
        `<div style="${box};white-space:nowrap;text-overflow:ellipsis">${long}</div>
         <div style="${box};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1">${long}</div>
         <div style="${box};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">${long} ${long}</div>`,
      ),
    ).toEqual([]);
  });

  it('still reports text cut off with no ellipsis or clamp', async () => {
    const found = await overflow(
      `<div style="${box};white-space:nowrap">${long}</div>
       <div style="${box};height:20px">${long} ${long}</div>`,
    );
    expect(found).toHaveLength(2);
    expect(found[0]).toMatch(/^div "Waits for .*": \d+×\d+ in 222×\d+$/);
  });
});
