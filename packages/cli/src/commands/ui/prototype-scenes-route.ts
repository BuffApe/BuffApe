import { type PrototypeScenesReply, workbenchApi } from '@buffcore/contracts/workbench';
import { prototypeSceneReader } from './prototype-scenes-read.ts';
import type { UiRoute } from './routes.ts';

/** The route answers scene identities only: a scene's view name stays inside the studio. */
function identities(reply: PrototypeScenesReply): PrototypeScenesReply {
  return reply.ok
    ? { ok: true, scenes: reply.scenes.map(({ key, title, surface }) => ({ key, title, surface })) }
    : reply;
}

/** Loading project code needs snapshot authority before the reader can run. */
export function prototypeScenesRoute(root: string): UiRoute {
  const read = prototypeSceneReader(root);
  return {
    method: 'GET',
    path: workbenchApi.prototypeScenes,
    readable: true,
    right: 'build',
    origin: true,
    handle: async () => ({ status: 200, body: identities(await read()) }),
  };
}
