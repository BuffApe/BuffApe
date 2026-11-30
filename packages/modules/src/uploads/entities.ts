import { UPLOAD_STATUSES, type Upload as UploadDto } from '@buffcore/contracts/uploads';
import { defineEntity, type InferEntity, p, primaryId } from '@buffcore/db';

/**
 * An upload: its account, the profile it is about (if any), its kind and how far it is. The
 * files live in private storage under `uploads/<id>/` (`files.ts`): the original until the job
 * has processed it, then the processed file until `deleteAfter`, when the row goes too. The row
 * holds no content, so nothing is marked; the files go with the account or the profile.
 */
export const Upload = defineEntity({
  name: 'Upload',
  tableName: 'uploads',
  properties: {
    /** Made by the upload route before the file is stored, so the storage keys know it. */
    id: primaryId(),
    accountId: p.uuid().index(),
    profileId: p.uuid().nullable().index(),
    kind: p.text(),
    status: p.enum(UPLOAD_STATUSES),
    /** The stored file's media type: the original's, then the processed file's. */
    type: p.text(),
    createdAt: p.datetime(),
    deleteAfter: p.datetime().index(),
  },
});

export type UploadRow = InferEntity<typeof Upload>;

/** An upload as its readers see it. */
export const toUpload = (row: UploadRow): UploadDto => ({
  id: row.id,
  kind: row.kind,
  accountId: row.accountId,
  profileId: row.profileId ?? null,
  status: row.status,
  type: row.type,
  createdAt: row.createdAt.toISOString(),
  deleteAfter: row.deleteAfter.toISOString(),
});
