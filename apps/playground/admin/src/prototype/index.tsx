// The prototype viewer at /prototype and the admin's scenes at /_scene. Development only:
// main.tsx imports this file behind import.meta.env.DEV, so production builds leave it out.
import type { AdminOptions } from '@buffcore/admin-shell';
import { createPrototype } from '@buffcore/admin-shell/prototype';
import { studioCatalog, workbenchCatalog } from '@buffcore/admin-shell/workbench';
import scenes from '../../../prototype/scenes.ts';
import * as views from './views.ts';

/** The prototype's pages, from the console's own options. */
export const prototype = (options: AdminOptions) =>
  createPrototype({
    ...options,
    // The workbench's strings (`ape ui`), for its scenes only: the console never shows it.
    catalogs: [...(options.catalogs ?? []), workbenchCatalog, studioCatalog],
    scenes,
    views,
    home: true,
  });
