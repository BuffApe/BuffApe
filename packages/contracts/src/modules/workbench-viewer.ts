import { z } from 'zod';

export const RIGHTS = [
  'approve:brand',
  'approve:prototype',
  'approve:release',
  'approve:money',
  'approve:data',
  'approve:plan',
  'build',
  'comment',
  'settings',
  'read:chats',
  'read:agents',
  'read:runs',
] as const;
export type Right = (typeof RIGHTS)[number];
export const viewerSchema = z.object({
  name: z.string().min(1),
  email: z.email().optional(),
  role: z.string().min(1),
  rights: z.union([z.literal('all'), z.array(z.enum(RIGHTS))]),
  /** The seat's own person. Missing means someone else, so a host that says nothing is safe; `ape ui` on a person's own computer is always its own. */
  own: z.boolean().optional(),
  /** The member's stored language (a language tag); the studio reads in it unless told otherwise. */
  locale: z
    .string()
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
    .optional(),
});
export type Viewer = z.infer<typeof viewerSchema>;
export const canApprovePlaces = (viewer?: Viewer): boolean =>
  viewer?.own === true && (viewer.rights === 'all' || viewer.rights.includes('approve:data'));

export const machineSchema = z.object({ name: z.string().min(1), short: z.string().min(1) });
export type Machine = z.infer<typeof machineSchema>;
