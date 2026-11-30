import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

export const NoteEntity = defineEntity({
  name: 'Note',
  tableName: 'notes',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    /** The profile that wrote it on a shared device; null for a member's own. */
    profileId: p.uuid().nullable().index(),
    title: p.text(),
    body: p.text(),
    /** An upload of the `note_image` kind in the same account. */
    imageId: p.uuid().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
  },
});
markSensitive('Note', { body: 'content' });

export const toNote = (n: {
  id: string;
  title: string;
  body: string;
  imageId?: string | null;
  createdAt: Date;
}) => ({
  id: n.id,
  title: n.title,
  body: n.body,
  imageId: n.imageId ?? null,
  createdAt: n.createdAt.toISOString(),
});
