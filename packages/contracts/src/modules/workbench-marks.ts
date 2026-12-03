import { z } from 'zod';

/** App px on a device's screen: whole, never negative, never past a large monitor. */
const px = z.number().int().min(0).max(10_000);
const box = z.strictObject({ x: px, y: px, w: px, h: px });
const point = z.strictObject({
  x: z.number().int().min(0).max(100_000),
  y: z.number().int().min(0).max(100_000),
});
/**
 * How far the app was scrolled when marked: the page, and its tallest scroller (the box a screen's
 * content scrolls in). A mark's px are on the screen; the picture is scrolled the same way.
 */
export const markScroll = z.strictObject({ page: point, inner: point });
export type MarkScroll = z.infer<typeof markScroll>;
/**
 * `POST /api/prototype/shot`: a picture of the running app at one screen and device, opened by the
 * snapshot's browser at that size, with the person's marks drawn on it and numbered. Only numbers
 * and the app's own journey and data keys cross: never a note, never the app's data.
 */
export const markShotBody = z.strictObject({
  journey: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
    .optional(),
  step: z.number().int().min(0).max(999).optional(),
  data: z.enum(['full', 'empty', 'loading', 'error']).optional(),
  locale: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/),
  mode: z.enum(['light', 'dark']),
  scroll: markScroll.optional(),
  view: z.strictObject({
    width: z.number().int().min(160).max(3_000),
    height: z.number().int().min(160).max(3_000),
  }),
  marks: z
    .array(
      z.strictObject({
        n: z.number().int().min(1).max(99),
        kind: z.enum(['comment', 'area', 'draw']),
        box: box.optional(),
        points: z
          .array(z.tuple([px, px]))
          .min(2)
          .max(400)
          .optional(),
      }),
    )
    .min(1)
    .max(20),
});
export type MarkShotBody = z.infer<typeof markShotBody>;
/** The picture, as a chat message's image attachment takes it. */
export const markShotAnswer = z.strictObject({
  type: z.literal('image/png'),
  data: z
    .string()
    .min(4)
    .max(5 * 1024 * 1024)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
