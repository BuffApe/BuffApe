import { z } from 'zod';

/**
 * The studio's heart (C4): `GET /api/heart` says what it still asks, `POST /api/heart` records an
 * answer. The local `ape` server reads and writes the per-person community state and sends the
 * letter's sign-up; the page never talks to the project's home itself.
 */
export const heartApi = '/api/heart';

export const heartReply = z.object({
  /** False hides the heart: the home is off, the studio is hosted, or both lines are done. */
  on: z.boolean(),
  /** The star line still shows. */
  star: z.boolean(),
  /** The letter line still shows. */
  letter: z.boolean(),
  /** The nudge after the first real win, until the panel is opened. */
  dot: z.boolean(),
  /** From `git config user.email`, shown and editable; empty when unset. */
  email: z.string(),
  /** The repository's web address, for Star on GitHub; null hides that button's link. */
  repository: z.string().nullable(),
});
export type HeartReply = z.infer<typeof heartReply>;

export const heartBody = z.discriminatedUnion('action', [
  /** The panel was opened: the dot goes for good. */
  z.object({ action: z.literal('opened') }),
  /** The app opened in the preview: the first one shows the dot. */
  z.object({ action: z.literal('win') }),
  /** Star on GitHub or Already did. */
  z.object({ action: z.literal('star') }),
  /** Subscribe: the server sends it (contract 2). */
  z.object({
    action: z.literal('letter'),
    email: z.email().max(254),
    locale: z.string().min(2).max(35),
  }),
]);
export type HeartBody = z.infer<typeof heartBody>;
