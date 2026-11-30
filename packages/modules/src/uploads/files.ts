/** Where an upload's files live in private storage: one folder per upload. */

export const uploadFolder = (id: string) => `uploads/${id}/`;
/** The file as it was uploaded, kept only until the job has processed it. */
export const originalKey = (id: string) => `${uploadFolder(id)}original`;
/** What the product's processor answered, kept until the upload's day. */
export const processedKey = (id: string) => `${uploadFolder(id)}processed`;
/** Both of an upload's keys, for a deletion to remove once it commits. */
export const uploadKeys = (id: string) => [originalKey(id), processedKey(id)];
