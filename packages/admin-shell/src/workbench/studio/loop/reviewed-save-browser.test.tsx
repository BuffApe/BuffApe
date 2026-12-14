import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { toCss } from '@buffcore/tokens';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { theme } from '../../theme.ts';
import { studioCatalog } from '../i18n/index.ts';
import { BrandPage } from './BrandPage.tsx';
import { BriefPage } from './BriefPage.tsx';
import { JourneysPage } from './JourneysPage.tsx';
import { PlanPage } from './PlanPage.tsx';
import { PrototypePage } from './PrototypePage.tsx';
import { PrototypeSnapshot } from './PrototypeSnapshot.tsx';
import { RecordFeedback } from './RecordFeedback.tsx';
import type { ReviewedSave } from './useReviewedSave.ts';

const files = [
  'plan/brief.md',
  'screens/NewView.tsx',
  'design/theme.ts',
  'screens/OldView.tsx',
  'prototype/snapshots/earlier/report.json',
] as const;
const noop = () => {};

function saveViews(review: ReviewedSave) {
  const draft = { review };
  const record = { review, saved: false };
  return {
    Brief: <BriefPage sample={studioSample} draft={draft} />,
    Plan: <PlanPage sample={studioSample} draft={draft} />,
    Brand: <BrandPage sample={studioSample} level={null} draft={draft} />,
    Journeys: <JourneysPage sample={studioSample} draft={draft} />,
    Prototype: (
      <PrototypePage
        sample={studioSample}
        view={{ version: 'v1', focus: 'both', data: 'full', step: 0, record }}
      />
    ),
    Snapshot: (
      <PrototypeSnapshot
        pending={false}
        record={record}
        onSave={noop}
        onStart={noop}
        onStop={noop}
        onRecord={noop}
      />
    ),
    Record: <RecordFeedback result={record} />,
  };
}

it.each(['en', 'es'])(
  '%s: Chromium names every studio save checkbox with its path and visible marks',
  async (locale) => {
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
    const t = translator.forLocale(locale);
    const expected = [
      files[0],
      `${files[1]} ${t('studio.save.add')}`,
      `${files[2]} ${t('studio.save.modify')}`,
      `${files[3]} ${t('studio.save.delete')}`,
      `${files[4]} ${t('studio.save.add')} ${t('studio.save.earlierSnapshot')}`,
    ];
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage();
      const session = await page.context().newCDPSession(page);
      for (const phase of ['preview', 'saving'] as const) {
        const review: ReviewedSave = {
          phase,
          candidates: files,
          files: files.slice(0, 1),
          kinds: {
            [files[1]]: 'add',
            [files[2]]: 'modify',
            [files[3]]: 'delete',
            [files[4]]: 'add',
          },
          earlierSnapshots: [files[4]],
          toggle: noop,
          confirm: noop,
          reload: noop,
        };
        for (const [view, content] of Object.entries(saveViews(review))) {
          const markup = renderToStaticMarkup(
            <I18nProvider translator={translator}>{content}</I18nProvider>,
          );
          await page.setContent(
            `<!doctype html><html lang="${locale}"><style>${toCss(theme)}</style><body>${markup}</body></html>`,
          );
          // Brand keeps its file list in a closed Details section: open it, as a person would.
          await page.evaluate(() => {
            for (const region of document.querySelectorAll('section[hidden]'))
              region.removeAttribute('hidden');
          });
          const disclosure = page
            .locator('details')
            .filter({ has: page.locator('input[type=checkbox]') });
          await disclosure.locator('summary').click();
          const checks = disclosure.getByRole('checkbox');
          expect(await checks.count(), view).toBe(files.length);
          // Read Chromium's computed accessibility tree, including disabled saving controls.
          const { nodes } = await session.send('Accessibility.getFullAXTree');
          expect(
            nodes.filter((node) => node.role?.value === 'checkbox').map((node) => node.name?.value),
            `${view}: ${phase}`,
          ).toEqual(expected);
          for (const name of expected)
            expect(
              await disclosure.getByRole('checkbox', { name, exact: true }).count(),
              view,
            ).toBe(1);
          expect(await checks.first().isChecked(), view).toBe(true);
          expect(await checks.last().isChecked(), view).toBe(false);
          expect(await checks.first().isDisabled(), view).toBe(phase === 'saving');
        }
      }
    } finally {
      await browser.close();
    }
  },
);
