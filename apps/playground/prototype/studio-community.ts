// Draft C1: the community loop's studio pieces (requests/2026-12-12-community-loop.md), each at the
// admin's width and a phone's, for the owner's review before C3, C4, C8 and C9 build them.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { type CommunityMoment, communityData } from './studio-community-data.ts';

const moments: [CommunityMoment, string][] = [
  ['top-chip', 'Top bar: the New version chip, the flag and the heart'],
  ['top-security', 'Top bar: the chip as a security warning'],
  ['top-dot', 'Top bar: the heart with its dot, after the first running app'],
  ['news-one', "What's new: one release behind"],
  ['news-many', "What's new: several releases, then “and N more”"],
  ['news-steps', "What's new: steps needed for AI and payments"],
  ['news-security', "What's new: a security release"],
  ['news-now', 'Now in your studio, after an upgrade'],
  ['heart-both', "The heart's panel: the star and the letter"],
  ['heart-star', "The heart's panel: the star left (letter done)"],
  ['heart-letter', "The heart's panel: the letter left (star done)"],
  ['heart-email', "The heart's panel: “Check your email”"],
  ['usage-ask', 'Usage: the ask with its sample'],
  ['usage-data', 'Usage: the Usage data page under Settings'],
  ['report-picture', 'Report: the captured tab with boxes hiding parts'],
  ['report-paste', 'Report: the paste fallback'],
  ['report-details', 'Report: the details list, each line removable'],
  ['report-turn', 'Report: the last agent turn ticked, shown in full'],
  ['report-offline', 'Report: queued while offline'],
  ['report-thanks', 'Report: the thank-you with the number'],
  ['error-stuck', '“Report this” on a stuck turn'],
  ['home-security', "The home's one line for a security release"],
];

export const studioCommunityScenes: SceneInput<{ admin: typeof admin }>[] = moments.flatMap(
  ([moment, title]) =>
    [false, true].map((phone) => ({
      key: `studio-community-${moment}${phone ? '-phone' : ''}`,
      title: `${title}${phone ? ' · phone' : ''}`,
      surface: 'admin' as const,
      group: 'Studio community',
      view: 'StudioCommunity' as const,
      ...(phone ? { frame: 'phone' as const } : {}),
      props: communityData(moment, phone),
    })),
);
