// The media library (CT12) on uploads: list, alt text, the missing-alt list, where each medium
// is used, and removal refused while in use. Plain functions; their routes and actions are added
// with the others.
export { MediaEntity, mediaEntities } from './entities.ts';
export { mediaInUse, notMedia } from './errors.ts';
export { FORGET_MEDIA_JOB, forgetMedia, mediaJobs } from './forget.ts';
export {
  addMedia,
  listMedia,
  listMissingAlt,
  MEDIA_UPLOAD_KIND,
  type MediaItem,
  setAltText,
} from './library.ts';
export { forgetGoneMedia, mediaPrivacy } from './privacy.ts';
export {
  currentReferences,
  type MediaReference,
  mediaId,
  referencedAnywhere,
} from './references.ts';
export { removeMedia } from './remove.ts';
export { type MediaUse, mediaUses, uploadIdsIn, valuesAt } from './usage.ts';
