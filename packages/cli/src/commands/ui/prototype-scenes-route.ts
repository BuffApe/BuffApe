import { workbenchApi } from '@buffcore/contracts/workbench';
import { prototypeSceneReader } from './prototype-scenes-read.ts';
import type { UiRoute } from './routes.ts';

/** Loading project code needs snapshot authority before the reader can run. */
export function prototypeScenesRoute(root: string): UiRoute {
  const read = prototypeSceneReader(root);
  return {
    method: 'GET',
    path: workbenchApi.prototypeScenes,
    readable: true,
    right: 'build',
    origin: true,
    handle: async () => ({ status: 200, body: await read() }),
  };
}
