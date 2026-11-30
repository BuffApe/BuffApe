import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { studioLater } from './studio-later-sample.ts';
import { studioSample } from './studio-sample.ts';

const dev = {
  ...studioLater.dev,
  docker: 'ok' as const,
  state: 'running' as const,
  processes: [
    { name: 'app', how: '', port: 'http://localhost:8502', state: 'running' as const },
    { name: 'admin', how: '', port: 'http://localhost:8501', state: 'running' as const },
    { name: 'api', how: '', port: 'http://localhost:8500', state: 'running' as const },
  ],
};

/** The two LK1 pages, using their existing views at desktop and phone widths. */
export const studioLinkScenes: SceneInput<{ admin: typeof admin }>[] = [false, true].flatMap(
  (phone) => {
    const frame = phone ? 'phone' : 'admin';
    const suffix = phone ? '-phone' : '';
    return [
      {
        key: `studio-lk1-dev${suffix}`,
        title: 'Dev server: addresses open in a new tab',
        surface: 'admin',
        group: 'Workbench studio',
        view: 'StudioLater',
        frame,
        props: {
          moment: 'devserver',
          sample: { ...studioLater, dev, talk: { ...studioLater.talk, devserver: [] } },
        },
      },
      {
        key: `studio-lk1-prototype${suffix}`,
        title: 'Prototype: open the playable app',
        surface: 'admin',
        group: 'Workbench studio',
        view: 'StudioLinkPrototype',
        frame,
        props: {
          appUrl: 'http://localhost:8502',
          sample: studioSample,
          view: { version: 'v1', focus: 'patient', data: 'full', step: 0 },
        },
      },
    ] satisfies SceneInput<{ admin: typeof admin }>[];
  },
);
