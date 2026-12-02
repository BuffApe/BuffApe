/** A place changes version when its location or passed value changes (`side:prototype` moved beside the prototype in 2). */
export const PLACE_VERSIONS = {
  'rail.end': 1,
  'top.end': 1,
  'top.below': 1,
  'tabs:brief': 1,
  'tabs:plan': 1,
  'tabs:brand': 1,
  'tabs:journeys': 1,
  'tabs:prototype': 1,
  'tabs:build': 1,
  'tabs:release': 1,
  'tabs:live': 1,
  'tabs:work': 1,
  'tabs:issues': 1,
  'tabs:extensions': 1,
  'tabs:setup': 1,
  'tabs:agents': 1,
  'tabs:devices': 1,
  'tabs:dev': 1,
  'tabs:new': 1,
  'tabs:extension': 1,
  page: 1,
  screen: 1,
  'side:brief': 1,
  'side:release': 1,
  'side:prototype': 2,
  'side:work': 1,
  'agents.end': 1,
  'chat.end': 1,
  'approve:brand': 1,
  'approve:prototype': 1,
  'approve:release': 1,
  'approve:money': 1,
  'approve:data': 1,
  'approve:plan': 1,
  'card:change': 1,
  'card:server': 1,
  'costs.end': 1,
  'dialog:host': 1,
  'setup.end': 1,
  'issues.top': 1,
  'issues.source': 1,
  'work.changes': 1,
} as const;

export type PlaceId = keyof typeof PLACE_VERSIONS;

/** Data places carry a host's facts that the studio draws itself; a host never draws into them. */
export type DataPlaceId = 'issues.source' | 'work.changes';
/** The places a host can draw its own elements into. */
export type DrawPlaceId = Exclude<PlaceId, DataPlaceId>;
