import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  type SimpleDevice,
  type SimpleLook,
  type SimplePane,
  simpleData,
} from './studio-simple-data.ts';

const looks: readonly [SimpleLook, string][] = [
  ['ready', 'A version is ready: Approve is the one button'],
  ['picker', 'Try a journey: the picker, grouped by who it is for'],
  ['journey', 'A journey playing: Back and Next under the preview'],
  ['options', 'The preview’s menu: data and sign-in help'],
  ['problem', 'The checks found a problem: the agent is fixing it'],
];

const scene = (
  look: SimpleLook,
  pane: SimplePane,
  phone: boolean,
  title: string,
  key: string,
  device: SimpleDevice = 'phone',
) => ({
  key: `studio-simple-${key}`,
  title: `Simple · ${title}${phone ? ' · phone' : ''}`,
  group: 'Studio, made simple',
  surface: 'admin' as const,
  view: 'StudioSimple' as const,
  ...(phone ? { frame: 'phone' as const } : {}),
  props: { look, pane, device, data: simpleData },
});

export const studioSimpleScenes: SceneInput<{ admin: typeof admin }>[] = [
  ...looks.flatMap(([look, title]) =>
    [false, true].map((phone) =>
      scene(look, 'page', phone, title, `${look}${phone ? '-phone' : ''}`),
    ),
  ),
  scene('ready', 'page', false, 'a tablet in the frame', 'tablet', 'tablet'),
  scene('ready', 'page', false, 'a desktop in the frame', 'desktop', 'desktop'),
  scene('ready', 'agent', true, 'the agent’s reply, plain words first', 'ready-agent-phone'),
];
