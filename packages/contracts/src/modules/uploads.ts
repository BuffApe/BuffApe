// Uploads (the `uploads` feature, PRIVACY_SECURITY.md): a member, or a device acting as a profile,
// uploads a file of a kind the product declares. A job runs the product's processor once and
// deletes the original; the processed file stays private, read through the API, until its day.
import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * `waiting` for the worker, then `processing`; `ready` once the processed file is stored and the
 * original deleted; `failed` when the processor (or storing) failed, with no file kept.
 */
export const UPLOAD_STATUSES = ['waiting', 'processing', 'ready', 'failed'] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

/** An upload, as the account's members and the profile it is about read it. */
export const Upload = z.object({
  id: zId,
  /** The product's kind, e.g. `schoolwork`. */
  kind: z.string(),
  /** Null for a kind the product owns (`owner: 'product'`): it belongs to no account. */
  accountId: zId.nullable(),
  /** The profile it is about; null for the account's own. */
  profileId: zId.nullable(),
  status: z.enum(UPLOAD_STATUSES),
  /** The stored file's media type: the original's until it is ready, then the processed file's. */
  type: z.string(),
  createdAt: z.iso.datetime(),
  /** When it is deleted, file and all: the kind's days after it was uploaded. */
  deleteAfter: z.iso.datetime(),
});
export type Upload = z.infer<typeof Upload>;

/**
 * Upload a file of a kind: `POST` the file's bytes as the body, its media type as `content-type`
 * (one of the kind's types, within its size cap). Not JSON, so outside the route schemas; it
 * answers an `Upload`, `waiting`. A device acting as a profile uploads for that profile; a member
 * names the account, and may name one of its profiles, in the query (`UploadTarget`). Answers 415
 * for another type, 413 over the cap, 403 `consent_required` when the profile lacks a consent the
 * product requires, 404 for a kind the product doesn't declare.
 */
export const UPLOAD_PATH = '/v1/uploads/:kind';

/** A member's upload: which of their accounts it is for, and which of its profiles it is about. */
export const UploadTarget = z.object({
  accountId: zId.optional(),
  profileId: zId.optional(),
});
export type UploadTarget = z.infer<typeof UploadTarget>;

/**
 * Read a ready upload's processed file (not JSON, so outside the route schemas): a member of its
 * account, or a device acting as the profile it is about. Answers 404 to anyone else, 409 while it
 * isn't ready.
 */
export const UPLOAD_FILE_PATH = '/v1/uploads/:uploadId/file';

export const getUpload = route({
  method: 'GET',
  path: '/v1/uploads/:uploadId',
  params: z.object({ uploadId: zId }),
  response: Upload,
  actors: ['device', 'profile'],
  name: 'get_upload',
  description:
    'One upload and how far it is: for a member of its account, or a device acting as the profile it is about; for a kind the product owns, for operators with Owner or one of its roles.',
  closedBecause: "A person's app session",
});
