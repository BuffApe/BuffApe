import { buffcoreModules } from '@buffcore/modules';
import { defineApp } from '@buffcore/server';
import product from '../../../buffcore.config.ts';
import { extensions } from './extensions.gen.ts';
import tasks from './modules/tasks/manifest.ts';

/**
 * The composition: BuffCore's core and turned-on features first, then the extensions it grants
 * (`ape add` writes the list), then {{name}}'s own modules.
 */
export default defineApp({
  product,
  // Roles beyond the Owner, for the routes that name them (tasks' admin list: `support`).
  modules: [
    ...buffcoreModules(product, { identity: { roles: ['support'] } }),
    ...extensions,
    tasks,
  ],
});
