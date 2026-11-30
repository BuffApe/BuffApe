import { z } from 'zod';

export const commentSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  page: z.string().min(1).max(40),
  change: z
    .string()
    .regex(/^C-\d{3,}$/)
    .optional(),
  text: z.string().min(1).max(20_000),
  by: z.string().min(1),
  at: z.iso.datetime(),
});
export type Comment = z.infer<typeof commentSchema>;
export const newCommentBody = commentSchema.pick({ page: true, change: true, text: true });
