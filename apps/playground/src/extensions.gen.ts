// Written by `ape add` and `ape remove` from the extensions buffcore.config.ts grants: never edit it.
import affiliates from '@buffcore/affiliates';
import feedback from '@buffcore/feedback';
import payments from '@buffcore/payments';
import publish from '@buffcore/publish';
import { addedPackages, type ModuleManifest } from '@buffcore/server';
import site from '@buffcore/site';
import waitlist from '@buffcore/waitlist';

/** The extensions it grants, then the packages a cloud added (`.ape/added.json`, git-ignored). */
export const extensions: ModuleManifest[] = [
  feedback,
  waitlist,
  payments,
  affiliates,
  publish,
  site,
  ...(await addedPackages(import.meta.url)),
];
