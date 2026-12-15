import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { type DesignState, designData } from './studio-design-data.ts';

const states: readonly [DesignState, string][] = [
  ['brand-approved', 'Brand: approved direction and commit'],
  ['brand-waits', 'Brand: unsaved files, Approve saves them'],
  ['proto-record', 'Prototype: files Record version saves'],
  ['proto-toolbar', 'Prototype: canvas toolbar across the page'],
];

export const studioDesignScenes = states.map(([state, title]) => ({
  key: `studio-${state}`,
  title,
  surface: 'admin',
  group: 'Workbench studio',
  view: 'StudioDesign',
  props: designData(state),
})) satisfies SceneInput<{ admin: typeof admin }>[];
