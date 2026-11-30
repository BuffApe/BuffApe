// v0.7.3's prototype (BuffApe's alpha requests), with the made-up data in `data/operators-v073.ts`
// and `data/rail.ts`: Operations › Status with lines from modules and extensions (BR3), the
// operator's alerts in the operator menu (BR4; what an alert says is now the emails', tested in
// `@buffcore/emails`), and the grouped rail. Added to the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  owner,
  product,
  statusLines,
  statusLinesDown,
  statusManyGroups,
} from './data/operators-v073.ts';
import { manyExtensionsRail, playgroundRail } from './data/rail.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const menu = { ...owner, pages: 'on' } as const;

export const operatorsV073Scenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'status-lines',
    title: 'Operations › Status · the playground’s extensions add their lines, all healthy',
    surface: 'admin',
    view: 'StatusView',
    props: { ...statusLines, onRefresh: tap },
  },
  {
    key: 'status-lines-down',
    title: 'Operations › Status · an extension’s line down, another never reported (Unknown)',
    surface: 'admin',
    view: 'StatusView',
    props: { ...statusLinesDown, onRefresh: tap },
  },
  {
    key: 'status-lines-many',
    title: 'Operations › Status · many modules, the worst first',
    surface: 'admin',
    view: 'StatusView',
    props: { ...statusManyGroups, onRefresh: tap },
  },
  {
    key: 'operator-alerts',
    title: 'Operator menu · an Owner’s alerts: urgent on, the daily digest off',
    surface: 'admin',
    view: 'OperatorMenuScene',
    props: { ...menu, alerts: { urgent: true, digest: false } },
  },
  {
    key: 'operator-alerts-off',
    title: 'Operator menu · both alerts off, says nothing comes; pages by email',
    surface: 'admin',
    view: 'OperatorMenuScene',
    props: { ...menu, pages: 'email', alerts: { urgent: false, digest: false } },
  },
  {
    key: 'rail-grouped',
    title: 'The rail · the playground’s, grouped: Members, Product, System',
    surface: 'admin',
    view: 'RailScene',
    props: { product, sections: playgroundRail, current: 'accounts' },
  },
  {
    key: 'rail-many',
    title: 'The rail · nine extensions under Infrastructure, Business and System',
    surface: 'admin',
    view: 'RailScene',
    props: { product, sections: manyExtensionsRail, current: 'workers' },
  },
  {
    key: 'rail-phone',
    title: 'The rail · on a phone, folded: a line between groups',
    surface: 'admin',
    view: 'RailScene',
    props: { product, sections: playgroundRail, current: 'accounts', collapsed: true },
    frame: 'phone',
  },
  {
    key: 'rail-phone-open',
    title: 'The rail · on a phone, open',
    surface: 'admin',
    view: 'RailScene',
    props: { product, sections: playgroundRail, current: 'accounts', collapsed: false },
    frame: 'phone',
  },
  {
    key: 'rail-phone-unsaved',
    title: 'The rail on a phone with no saved choice starts folded',
    surface: 'admin',
    view: 'RailScene',
    props: { product, sections: playgroundRail, current: 'accounts' },
    frame: 'phone',
  },
  {
    key: 'rail-find',
    title: 'Find a page in the console',
    surface: 'admin',
    view: 'RailScene',
    props: { product, sections: playgroundRail, current: 'accounts', findOpen: true },
  },
  {
    key: 'rail-find-phone',
    title: 'Find a page on a phone',
    surface: 'admin',
    view: 'RailScene',
    props: { product, sections: playgroundRail, current: 'accounts', findOpen: true },
    frame: 'phone',
  },
];

export const operatorsV073Flows: Flow[] = [
  {
    key: 'incident',
    title: 'An incident: Status, and who hears about it',
    steps: [
      { scene: 'status-lines-down', caption: 'A line goes down; Status puts it first.' },
      {
        scene: 'operator-alerts',
        caption: 'Each Owner picks what comes to them: at once, and the day in one email.',
      },
    ],
  },
];
