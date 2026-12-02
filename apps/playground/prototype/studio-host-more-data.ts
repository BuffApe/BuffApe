import type { HostPartSources } from '@buffcore/contracts/workbench';
import type { LaterSample } from '../admin/src/prototype/views.ts';
import { studioLater } from './studio-later-sample.ts';
import { type SimpleData, simpleData } from './studio-simple-data.ts';

export type HostMoreMoment =
  | 'rail'
  | 'side'
  | 'release'
  | 'server'
  | 'theme-host'
  | 'theme-default';

/** Every sample value travels in the scene's props: a fictional host and the studio around it. */
export interface StudioHostMoreProps {
  moment: HostMoreMoment;
  phone: boolean;
  simple: SimpleData;
  later: Pick<LaterSample, 'release' | 'live' | 'servers' | 'usage'>;
  product: { name: string; branch: string };
  agent: string;
  /** The host's map, as `createUiServer({ hostParts })` takes it; the scenes draw its modules. */
  host: Required<Pick<HostPartSources, 'label' | 'rail'>>;
  team: readonly { name: string; role: string }[];
  /** The chat beside the themed moments, so the theme shows on its messages too. */
  talk: readonly { from: 'you' | 'agent'; text: string }[];
}

export function hostMoreData(moment: HostMoreMoment, phone: boolean): StudioHostMoreProps {
  return {
    moment,
    phone,
    simple: simpleData,
    later: {
      release: studioLater.release,
      live: studioLater.live,
      servers: studioLater.servers,
      usage: studioLater.usage,
    },
    product: { name: 'Notes', branch: 'c-003-notes-list' },
    agent: 'Claude Code',
    host: {
      label: 'Harbor Studio',
      rail: [
        { id: 'team', label: 'Team', source: '/host/team.js', icon: 'users' },
        { id: 'machine', label: 'Machine', source: '/host/machine.js', icon: 'monitor' },
      ],
    },
    team: [
      { name: 'Example owner', role: 'Owner' },
      { name: 'Example designer', role: 'Can edit' },
      { name: 'Example reviewer', role: 'Can comment' },
    ],
    talk: moment.startsWith('theme')
      ? [
          { from: 'you', text: 'Check the home scene still fits on a phone.' },
          {
            from: 'agent',
            text: 'Snapshot taken: the home scene fits at 390 and 1440, light and dark. No problems found.',
          },
        ]
      : [],
  };
}
