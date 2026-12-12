// The studio's side of content (CT14): what the studio's Content place reads and does, found by
// the studio's local server through the `publish.studio` registry, so the CLI needs no dependency
// on this package; and the console's one-time notice of the starter drafts.
import { type Contribution, registry } from '@buffcore/server';
import { startDraft } from './draft.ts';
import { readStudio } from './read.ts';
import type { ContentStudio } from './types.ts';

export { STUDIO_RELEASE } from './change.ts';
export { startDraft } from './draft.ts';
export { readStudio } from './read.ts';
export { starterRoutes } from './routes.ts';
export { sampleOf } from './samples.ts';
export { dismissStarters, makeStarters, pendingStarters, starterRecords } from './starters.ts';
export type * from './types.ts';
export { blockUsage, kindUsage } from './usage.ts';

/** Where the studio's server finds it: one entry, `publish`. */
export const contentStudios = registry<ContentStudio>('publish.studio');

/** Publish's entry, for its `contributes`. */
export const studioEntry: Contribution = contentStudios.add({
  publish: { read: readStudio, startDraft },
});
