import type { ModuleManifest } from './module.ts';

/** What an extension declares beyond a module's fields. */
export interface ExtensionDeclares {
  /** The sensitive kinds it holds or receives (its fields' marks, its routes' `carries`). */
  reads: readonly string[];
  /** The only hosts it calls, through `outbound(ctx)`. */
  hosts: readonly string[];
  /**
   * Its own routes other packages may call through `useAction` (`<key>.<name>`).
   * Each needs an AI description at least 40 characters long beyond its method and path.
   * Writes need `action`. A write named `send` or `send_*` also needs `carries`, even when empty.
   */
  offers?: readonly string[];
  /** Other packages' actions it calls through `useAction`, when a package that's on offers them. */
  uses?: readonly string[];
  /** Where it sends people's data outside the product (each host is one of `hosts`). */
  places?: readonly DataPlace[];
  /** The account upload kinds it stores through `storeUpload(ctx, input)`. */
  uploads?: readonly string[];
}

/** One place outside the product an extension sends people's data to: who runs it, which fields. */
export interface DataPlace {
  host: string;
  who: string;
  fields: readonly string[];
}

/** An extension has no raw HTTP, kernel hook points or worker of its own (EXTENSIONS.md). */
export interface ExtensionManifest
  extends Omit<ModuleManifest, 'scope' | 'plugin' | 'hooks' | 'extension' | 'worker'>,
    Partial<ExtensionDeclares> {}

/**
 * A package written apart from the products that compose it: `export default defineExtension({
 * key: 'feedback', reads: ['content'], hosts: [], … })`. Everything it names starts with its key,
 * and a product grants what it declares in `buffcore.config.ts` (`ape add` writes the grant).
 */
export function defineExtension(manifest: ExtensionManifest): ModuleManifest {
  const { reads = [], hosts = [], places, offers, uses, uploads, ...module } = manifest;
  return {
    ...module,
    scope: 'app',
    extension: {
      reads,
      hosts,
      ...(places ? { places } : {}),
      ...(offers ? { offers } : {}),
      ...(uses ? { uses } : {}),
      ...(uploads === undefined ? {} : { uploads }),
    },
  };
}
