import type { SceneInput } from '@buffcore/config';
import type * as admin from './views.ts';

const items = Array.from({ length: 3 }, (_, index) => ({
  id: `dependency-${index + 1}`,
  number: index + 1,
}));
const detail = { summaryKey: 'playground.disclosure.details', items };

export const disclosureScenes = [
  {
    key: 'disclosure-closed',
    title: 'Disclosure · closed',
    surface: 'admin',
    group: 'Disclosure',
    view: 'DisclosureScene',
    props: detail,
  },
  {
    key: 'disclosure-open',
    title: 'Disclosure · open',
    surface: 'admin',
    group: 'Disclosure',
    view: 'DisclosureScene',
    props: { ...detail, defaultOpen: true },
  },
  {
    key: 'disclosure-long',
    title: 'Disclosure · a long open region',
    surface: 'admin',
    group: 'Disclosure',
    view: 'DisclosureScene',
    props: {
      summaryKey: 'playground.disclosure.all',
      count: 338,
      defaultOpen: true,
      items: Array.from({ length: 338 }, (_, index) => ({
        id: `dependency-${index + 1}`,
        number: index + 1,
      })),
    },
  },
  {
    key: 'disclosure-more',
    title: 'Disclosure · show 12 more inside a list',
    surface: 'admin',
    group: 'Disclosure',
    view: 'DisclosureScene',
    props: {
      summaryKey: 'playground.disclosure.more',
      count: 12,
      previewItems: items,
      items: Array.from({ length: 12 }, (_, index) => ({
        id: `dependency-${index + 4}`,
        number: index + 4,
      })),
    },
  },
  {
    key: 'disclosure-focus',
    title: 'Disclosure · keyboard focus',
    surface: 'admin',
    group: 'Disclosure',
    view: 'DisclosureScene',
    props: { ...detail, focus: true },
  },
  {
    key: 'disclosure-rtl',
    title: 'Disclosure · right-to-left',
    surface: 'admin',
    group: 'Disclosure',
    view: 'DisclosureScene',
    props: { ...detail, dir: 'rtl' },
  },
  {
    key: 'disclosure-phone',
    title: 'Disclosure · at 390 px',
    surface: 'admin',
    frame: 'phone',
    group: 'Disclosure',
    view: 'DisclosureScene',
    props: { ...detail, defaultOpen: true },
  },
] satisfies SceneInput<{ admin: typeof admin }>[];
