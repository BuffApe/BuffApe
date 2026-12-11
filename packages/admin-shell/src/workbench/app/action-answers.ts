// The server's answers to the studio's actions, read the same way everywhere: a refusal's sentence,
// an acknowledged send, and a save's result.
import { z } from 'zod';

export const actionRefusal = z.object({ error: z.string() });
const sendAck = z.object({ ok: z.literal(true) });
export const ok = (answer: unknown) => sendAck.safeParse(answer).success;
export function studioRefusal(answer: unknown): string | undefined {
  return actionRefusal.safeParse(answer).data?.error;
}
const saveResult = z.object({
  ok: z.boolean(),
  count: z.number().int().nonnegative().optional(),
  commit: z.string().optional(),
  files: z.array(z.string()).optional(),
  other: z.array(z.string()).optional(),
  /** A repository check changed these staged paths after review; main was not moved. */
  changed: z.array(z.string()).optional(),
  kinds: z.record(z.string(), z.enum(['add', 'modify', 'delete'])).optional(),
  candidates: z.array(z.string()).optional(),
  earlierSnapshots: z.array(z.string()).optional(),
  refused: z.object({ file: z.string().optional(), reason: z.string() }).optional(),
  preview: z.array(z.string()).optional(),
  fingerprint: z.string().optional(),
  detail: z.string().optional(),
});
export type SaveStep =
  | 'brief'
  | 'plan'
  | 'journeys'
  | 'structure'
  | 'brand'
  | 'prototype'
  | 'build'
  | 'release';
export type SaveResult = z.infer<typeof saveResult>;

export function readSaveResult(answer: unknown): SaveResult {
  const result = saveResult.safeParse(answer);
  const refused = actionRefusal.safeParse(answer);
  return result.success
    ? result.data
    : { ok: false, ...(refused.success ? { detail: refused.data.error } : {}) };
}
