import type { Subject } from '@buffcore/server';

/**
 * The one place privacy still names a type of subject: its routes say `profileId` (a deletion of
 * one profile, the type `profiles` adds to `privacySubjects`). Kept until the privacy screens'
 * prototype, since it is what those screens show.
 */
const PROFILE = 'profile';

/** A request's profile, for its API view; null for an account's, or another type of subject. */
export const profileIdOf = (r: { subjectType?: string | null; subjectId?: string | null }) =>
  r.subjectType === PROFILE ? (r.subjectId ?? null) : null;

/** The subject a deletion's body names, if any. */
export const subjectOfBody = (body: { profileId?: string | undefined }): Subject | undefined =>
  body.profileId ? { type: PROFILE, id: body.profileId } : undefined;
