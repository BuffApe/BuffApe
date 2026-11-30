// Written by `ape add` and `ape remove` from the extensions buffcore.config.ts grants: never edit it.
import affiliates from '@buffcore/affiliates';
import feedback from '@buffcore/feedback';
import payments from '@buffcore/payments';
import { addedPackages, type ModuleManifest } from '@buffcore/server';
import waitlist from '@buffcore/waitlist';

/** The extensions it grants, then the packages a cloud added (`.ape/added.json`, git-ignored). */
export const extensions: ModuleManifest[] = [
  feedback,
  waitlist,
  payments,
  affiliates,
  ...(await addedPackages(import.meta.url)),
];
