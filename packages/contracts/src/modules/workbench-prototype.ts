import { z } from 'zod';

/**
 * Only public scene identities cross the studio's on-demand read route. `view` (the scene's view
 * name) is read only inside the studio, to link a turn's written files to scenes; the route drops it.
 */
export const prototypeSceneMetadataSchema = z
  .object({
    key: z.string(),
    title: z.string(),
    surface: z.enum(['app', 'admin']),
    view: z.string().max(200).optional(),
  })
  .strict();
export const prototypeScenesReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), scenes: z.array(prototypeSceneMetadataSchema) }).strict(),
  z
    .object({ ok: z.literal(false), reason: z.enum(['timeout', 'failed', 'none', 'refused']) })
    .strict(),
]);
export type PrototypeSceneMetadata = z.infer<typeof prototypeSceneMetadataSchema>;
export type PrototypeScenesReply = z.infer<typeof prototypeScenesReplySchema>;

/** Identity only for a scene copied from a committed ancestor snapshot. */
export const reusedSnapshotSceneSchema = z.object({
  scene: z.string().min(1).max(100),
  commit: z.string().regex(/^[a-f0-9]{7,64}$/),
});
export type ReusedSnapshotScene = z.infer<typeof reusedSnapshotSceneSchema>;
