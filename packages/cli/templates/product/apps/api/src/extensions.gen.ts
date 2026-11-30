// Written by `ape add` and `ape remove` from the extensions buffcore.config.ts grants: never edit it.
import { addedPackages, type ModuleManifest } from '@buffcore/server';

/** The extensions it grants, then the packages a cloud added (`.ape/added.json`, git-ignored). */
export const extensions: ModuleManifest[] = [...(await addedPackages(import.meta.url))];
