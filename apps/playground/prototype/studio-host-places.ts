import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { type HostPlacesState, hostPlacesData } from './studio-host-places-data.ts';

const moments: [HostPlacesState, string][] = [
  ['setup-end', 'A host section at the end of Setup'],
  ['issues-top', 'A host banner above the Issues tabs'],
  ['setup-phone', 'A host section at the end of Setup on a phone'],
  ['setup-none', 'Setup with no host section'],
];
export const studioHostPlacesScenes: SceneInput<{ admin: typeof admin }>[] = moments.map(
  ([state, title]) => ({
    key: `studio-host-${state}`,
    title,
    surface: 'admin',
    group: 'Studio host parts',
    view: 'StudioHostParts',
    ...(state === 'setup-phone' ? { frame: 'phone' as const } : {}),
    props: hostPlacesData(state),
  }),
);
