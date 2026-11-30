// The console at phone width (W19): the screens the `clipped` check watches at 390 px. A DataList
// stacks its rows as cards there, the top bar keeps everything in view and the operator menu opens
// inside the screen. Added to the prototype in `scenes.ts`.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { owner } from './data/operators-v073.ts';
import { operators } from './data/passkeys.ts';
import { names, switches } from './data/switches.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const list = {
  passkeyCounts: { u_olivia: 2, u_ana: 2, u_tomas: 0 },
  operators,
  availableRoles: ['owner', 'support'],
  selfId: 'u_olivia',
} as const;

export const phoneWidthScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'design-admin-data-list-phone',
    title: 'Design › Admin › DataList · at 390 px, each row a card',
    surface: 'admin',
    view: 'DataListShowcase',
    props: {},
    frame: 'phone',
  },
  {
    key: 'ops-switches-phone',
    title: 'Kill switches · at 390 px, each switch a card with its button in view',
    surface: 'admin',
    view: 'KillSwitchesConsole',
    props: { switches, names, onOff: tap, onOn: tap },
    frame: 'phone',
  },
  {
    key: 'operators-phone',
    title: 'Operators · at 390 px, the list as cards',
    surface: 'admin',
    view: 'OperatorsResetScene',
    props: { ...list, selectedId: 'u_ana' },
    frame: 'phone',
  },
  {
    key: 'operator-menu-phone',
    title: 'Operator menu · at 390 px, the top bar and the open menu inside the screen',
    surface: 'admin',
    view: 'OperatorMenuScene',
    props: { ...owner, pages: 'on', alerts: { urgent: true, digest: false } },
    frame: 'phone',
  },
  {
    key: 'operator-menu-bar-phone',
    title:
      'Operator menu · at 390 px, the bar as a developer sees it: switches, light and dark, the menu',
    surface: 'admin',
    view: 'OperatorMenuScene',
    props: { ...owner, pages: 'on', alerts: { urgent: true, digest: false }, controls: true },
    frame: 'phone',
  },
];
