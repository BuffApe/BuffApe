import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * An upload in the media library (contract 4's `upload_media`): the upload it is, kept by the
 * `uploads` module with its files, and what the library adds, its alt text and title. Alt text
 * describes a picture for people who can't see it; it is not anyone's personal data.
 */
export const MediaEntity = defineEntity({
  name: 'PublishMedia',
  tableName: 'publish_media',
  properties: {
    id: primaryId(),
    uploadId: p.uuid().unique(),
    /** Empty until someone writes it: such media are on the missing-alt list. */
    alt: p.text().default(''),
    /** A picture that only decorates: it needs no alt text, and isn't on the missing-alt list. */
    decorative: p.boolean().default(false),
    title: p.text().nullable(),
    /** Set by the insert (`addMedia`). */
    createdAt: p.datetime(),
  },
});

export const mediaEntities = [MediaEntity];
