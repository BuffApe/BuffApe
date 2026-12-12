import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { type HostMoreMoment, hostMoreData } from './studio-host-more-data.ts';

const moments: [HostMoreMoment, string][] = [
  ['rail', 'Host rail entries, one open on its page'],
  ['side', 'A host panel beside the prototype'],
  ['release', 'A host block at the release approval'],
  ['server', 'A host block on each server card'],
  ['theme-host', 'The studio in a host theme'],
  ['theme-default', 'The same moment in the studio’s own theme'],
];
export const studioHostMoreScenes: SceneInput<{ admin: typeof admin }>[] = moments.flatMap(
  ([moment, title]) =>
    // On a phone the studio's own theme is `studio-simple-ready-phone`: no twin of its own.
    (moment === 'theme-default' ? [false] : [false, true]).map((phone) => ({
      key: `studio-host-${moment}${phone ? '-phone' : ''}`,
      title: `${title}${phone ? ' · phone' : ''}`,
      surface: 'admin' as const,
      group: 'Studio host parts',
      view: 'StudioHostParts' as const,
      ...(phone ? { frame: 'phone' as const } : {}),
      props: hostMoreData(moment, phone),
    })),
);
