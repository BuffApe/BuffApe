import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import en from './words.en.ts';
import es from './words.es.ts';

it.skipIf(!process.env.PROTOTYPE_CHOICE_BROWSER_URL).each(['en', 'es'])(
  '%s focuses chat and delegates only one choice at both widths',
  async (locale) => {
    const browser = await launchBrowser();
    const words = locale === 'es' ? es : en;
    try {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({
          viewport: { width, height: 1100 },
          hasTouch: width === 390,
        });
        await page.goto(
          sceneUrl(process.env.PROTOTYPE_CHOICE_BROWSER_URL ?? '', '0811-fu32d-choice-admin', {
            theme: 'precision',
            mode: 'light',
            locale,
          }),
        );
        await page.getByRole('heading', { name: words['fu32.title'] }).waitFor();
        const main = page.locator('main');
        const first = main.locator('section').first();
        const answer = first.getByRole('button', { name: words['fu32.answer'], exact: true });
        if (width === 390) await answer.tap();
        else {
          await answer.focus();
          await page.keyboard.press('Enter');
        }
        expect(await main.locator('textarea').evaluate((el) => document.activeElement === el)).toBe(
          true,
        );
        const draft = locale === 'es' ? 'Conservar mi respuesta' : 'Keep my answer';
        await main.locator('textarea').fill(draft);
        if (width === 390) await answer.tap();
        else {
          await answer.focus();
          await page.keyboard.press('Enter');
        }
        expect(await main.locator('textarea').inputValue()).toBe(draft);
        const choose = first.getByRole('button', { name: words['fu32.choose'], exact: true });
        if (width === 390) await choose.tap();
        else {
          await choose.focus();
          await page.keyboard.press('Space');
        }
        await first.getByText(words['fu32.suggestion'], { exact: true }).waitFor();
        expect(
          await main.getByRole('button', { name: words['fu32.choose'], exact: true }).count(),
        ).toBe(1);
        expect(await main.getByText(words['fu32.level'], { exact: true }).count()).toBe(1);
        await first.getByRole('button', { name: words['fu32.change'], exact: true }).click();
        expect(await main.locator('textarea').evaluate((el) => document.activeElement === el)).toBe(
          true,
        );
        for (const button of await page.getByRole('button').all()) {
          const box = await button.boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(44);
          expect(box?.height).toBeGreaterThanOrEqual(44);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);

it.skipIf(!process.env.PROTOTYPE_CHOICE_BROWSER_URL).each(['en', 'es'])(
  '%s keeps an unsent free-text answer on repeated keyboard or touch activation',
  async (locale) => {
    const browser = await launchBrowser();
    const words = locale === 'es' ? es : en;
    const draft = locale === 'es' ? 'Conservar mi respuesta' : 'Keep my answer';
    try {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({
          viewport: { width, height: 1100 },
          hasTouch: width === 390,
        });
        await page.goto(
          sceneUrl(process.env.PROTOTYPE_CHOICE_BROWSER_URL ?? '', '0811-fu32d-text-admin', {
            theme: 'precision',
            mode: 'light',
            locale,
          }),
        );
        const main = page.locator('main');
        const answer = main.getByRole('button', { name: words['fu32.answer'], exact: true });
        await answer.click();
        await main.locator('textarea').fill(draft);
        if (width === 390) await answer.tap();
        else {
          await answer.focus();
          await page.keyboard.press('Enter');
        }
        expect(await main.locator('textarea').inputValue()).toBe(draft);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);
