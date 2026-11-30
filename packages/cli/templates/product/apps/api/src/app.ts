import { buffcoreModules } from '@buffcore/modules';
import { defineApp } from '@buffcore/server';
import product from '../../../buffcore.config.ts';
import { extensions } from './extensions.gen.ts';

/**
 * The composition: BuffCore's core and turned-on features first, then the extensions it grants
 * (`ape add` writes the list), then {{name}}'s own modules.
 */
export default defineApp({
  product,
  modules: [...buffcoreModules(product, {}), ...extensions],
});
