import { workbenchApi } from '@buffcore/contracts/workbench';
import { outsideRead } from './outside.ts';
import type { UiRoute } from './routes.ts';
import { studioT } from './studio-messages.ts';

export const outsideRoute: UiRoute = {
  method: 'GET',
  path: workbenchApi.outside,
  right: 'read:runs',
  origin: true,
  handle: async ({ hosted, outside, identity, signal }) => {
    if (!hosted || !outside || !identity)
      return { status: 404, body: { error: studioT('ui.outside.unavailable') } };
    return { status: 200, body: await outsideRead(outside, identity.viewer, signal) };
  },
};
