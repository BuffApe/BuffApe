// The start page's files: what plan/sources/ already holds when the page opens (a host may have
// put files there, and an idea in the product's local `.ape/start/idea.md`), and the refusal a
// page can act on. Files come in through `sourcesBody`, the same body and caps as the chat's.
import { z } from 'zod';
import { sourcesAnswer } from './workbench-chats.ts';

/** One file in plan/sources/: its path there, its size, and whether agents read its kind. */
export const startSourceSchema = z.object({
  path: z.string().min(1).max(500),
  bytes: z.number().int().nonnegative(),
  read: z.boolean(),
});
export type StartSource = z.infer<typeof startSourceSchema>;

export const startSourcesAnswer = z.object({
  files: z.array(startSourceSchema).max(1000),
  /** The host's idea from `.ape/start/idea.md` (at most 8,000 characters), removed once the brief starts. */
  idea: z.string().max(8000).optional(),
});
export type StartSourcesAnswer = z.infer<typeof startSourcesAnswer>;

/** What an addition on the start page answers: what was added, and the folder's files now. */
export const startSourcesAdded = sourcesAnswer.extend({ files: startSourcesAnswer.shape.files });

/** Remove one file, or a folder with everything in it, from plan/sources/ before the brief starts. */
export const startSourceRemove = z.object({ path: z.string().min(1).max(500) }).strict();

/** A refusal of an addition; `secret` names the file and line (never the value) a page may cut. */
export const sourcesRefusal = z.object({
  error: z.string(),
  secret: z
    .object({
      path: z.string(),
      line: z.number().int().positive(),
      rule: z.string(),
      /** A copy without it can be kept; false: the file can only be left out. */
      cut: z.boolean().optional(),
    })
    .optional(),
});
export type SourcesRefusal = z.infer<typeof sourcesRefusal>;
