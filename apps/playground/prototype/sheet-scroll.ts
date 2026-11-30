import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';

export const sheetScrollScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'sheet-long-phone',
    title: 'Sheet · long body · at 390 px',
    surface: 'admin',
    frame: 'phone',
    view: 'SheetScrollScene',
    props: { long: true },
  },
  {
    key: 'sheet-long-narrow',
    title: 'Sheet · long body · at 800 px',
    surface: 'admin',
    view: 'SheetScrollScene',
    props: { narrowFrame: true },
  },
  {
    key: 'sheet-short',
    title: 'Sheet · short body · unchanged',
    surface: 'admin',
    view: 'SheetScrollScene',
    props: {},
  },
  {
    key: 'sheet-focus-end',
    title: 'Sheet · long body · focused field near the end',
    surface: 'admin',
    frame: 'phone',
    view: 'SheetScrollScene',
    props: { long: true, focusEnd: true },
  },
];
