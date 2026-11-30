// The Content section of the rail: Items and Sets, from the content module, Runs when the
// product turned `generation` on, and Translations. Approval happens in the Inbox's set review.
import type { ProductInfo } from '../../admin-context.ts';
import type { AdminSection } from '../../registry.ts';
import { ItemsScreen } from './ItemsScreen.tsx';
import { ITEMS_PATH, RUNS_PATH, SETS_PATH, TRANSLATIONS_PATH } from './navigate.ts';
import { RunsScreen } from './RunsScreen.tsx';
import { SetsScreen } from './SetsScreen.tsx';
import { TranslationsScreen } from './TranslationsScreen.tsx';

const owner = ['owner'] as const;

export function contentSection(product: ProductInfo): AdminSection {
  return {
    key: 'content',
    label: 'admin.rail.content',
    items: [
      {
        key: 'items',
        path: ITEMS_PATH,
        label: 'admin.rail.contentItems',
        icon: 'file-text',
        roles: owner,
        screen: ItemsScreen,
      },
      {
        key: 'sets',
        path: SETS_PATH,
        label: 'admin.rail.contentSets',
        icon: 'layers',
        roles: owner,
        screen: SetsScreen,
      },
      ...(product.features.includes('generation')
        ? [
            {
              key: 'runs',
              path: RUNS_PATH,
              label: 'admin.rail.contentRuns',
              icon: 'list-checks',
              roles: owner,
              screen: RunsScreen,
            } as const,
          ]
        : []),
      {
        key: 'translations',
        path: TRANSLATIONS_PATH,
        label: 'admin.rail.contentTranslations',
        icon: 'globe',
        roles: owner,
        screen: TranslationsScreen,
      },
    ],
  };
}
