// Full-page companions to the snapshot's viewport screenshots: frame and controls together.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sceneUrl } from '@buffcore/config';
import {
  launchBrowser,
  openPage,
  openScene,
} from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { states } from './seeds.ts';

const out = new URL('../../snapshots/fa77ae9e/', import.meta.url);
await mkdir(out, { recursive: true });
const browser = await launchBrowser();
try {
  for (const width of [390, 1440]) {
    const page = await openPage(browser, { width, height: 1100 });
    for (const state of states) {
      const locale = 'en';
      const mode = width === 390 ? 'light' : 'dark';
      await openScene(
        page,
        sceneUrl(
          process.env.FU49_BROWSER_URL ?? 'http://localhost:8501',
          `0811-fu49d-${state}-admin`,
          { theme: 'playground', mode, locale },
        ),
        locale,
      );
      await page.screenshot({
        path: fileURLToPath(new URL(`fu49-review-${state}-${width}-${mode}.png`, out)),
        fullPage: true,
      });
    }
    await page.context().close();
  }
} finally {
  await browser.close();
}
