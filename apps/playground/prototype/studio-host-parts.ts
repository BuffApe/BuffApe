import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  type HostPartsState,
  hostPartsData,
  type StudioHostPartsProps,
} from './studio-host-parts-data.ts';

const moments: [HostPartsState, string][] = [
  ['filled', 'Three host parts'],
  ['absent', 'No host parts'],
  ['loading', 'A host part loading'],
  ['failed', 'A host part failed'],
  ['limited', 'A limited viewer'],
  ['phone', 'Agent connection on a phone'],
];
export const studioHostPartsScenes: (SceneInput<{ admin: typeof admin }> & {
  props: StudioHostPartsProps;
})[] = moments.map(([state, title]) => ({
  key: `studio-host-${state}`,
  title,
  surface: 'admin',
  group: 'Studio host parts',
  view: 'StudioHostParts',
  ...(state === 'phone' ? { frame: 'phone' as const } : {}),
  props: hostPartsData(state),
}));
