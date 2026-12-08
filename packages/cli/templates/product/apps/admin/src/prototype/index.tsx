// The prototype viewer at /prototype and the admin's scenes at /_scene. Development only:
// main.tsx imports this file behind import.meta.env.DEV, so production builds leave it out.
import type { AdminOptions } from '@buffcore/admin-shell';
import { createPrototype } from '@buffcore/admin-shell/prototype';
import scenes from '../../../../prototype/scenes.ts';
import { activity } from '../../../app/src/i18n/catalogs.gen.ts';
import * as views from './views.ts';

/** The prototype's pages, from the console's own options. */
export const prototype = (options: AdminOptions) =>
  createPrototype({
    ...options,
    catalogs: [activity, ...(options.catalogs ?? [])],
    scenes,
    views,
    home: true,
  });
