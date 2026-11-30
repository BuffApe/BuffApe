import { PRIVACY_REQUEST_STATUSES, PRIVACY_REQUEST_TYPES } from '@buffcore/contracts/privacy';
import { defineEntity, type InferEntity, p, primaryId } from '@buffcore/db';

/**
 * An export or a deletion someone asked for: of an account, or (a deletion) of one subject of it
 * (`subjectType`, `subjectId`, e.g. a profile). A deletion holds until `holdUntil`; once it has
 * run, its account (or subject) ID and a member who asked are replaced by the deletion's anonymous
 * ID, so the row says a deletion happened without saying whose. An export keeps its ZIP's storage
 * key until it expires.
 */
export const PrivacyRequest = defineEntity({
  name: 'PrivacyRequest',
  tableName: 'privacy_requests',
  properties: {
    id: primaryId(),
    type: p.enum(PRIVACY_REQUEST_TYPES),
    accountId: p.uuid().index(),
    subjectType: p.text().nullable(),
    subjectId: p.uuid().nullable().index(),
    status: p.enum(PRIVACY_REQUEST_STATUSES).default('waiting'),
    askedBy: p.text(),
    /** One of the kernel's actor kinds, or one a package adds. */
    askedByKind: p.text(),
    askedAt: p.datetime().onCreate(() => new Date()),
    holdUntil: p.datetime().nullable(),
    fileKey: p.text().nullable(),
    expiresAt: p.datetime().nullable(),
    endedAt: p.datetime().nullable(),
  },
});

export type PrivacyRequestRow = InferEntity<typeof PrivacyRequest>;
