import { reusedSnapshotSceneSchema } from '@buffcore/contracts/workbench';
import { z } from 'zod';

const identity = z.object({
  change: z.string(),
  checkout: z.string(),
  commit: z.string(),
});
const source = identity.extend({ dirty: z.boolean() });
export const snapshotReply = z.object({
  status: z.enum(['idle', 'serversNeeded', 'running', 'stopped', 'failed', 'passed']),
  source,
  run: source.optional(),
  progress: z
    .object({
      done: z.number().int().nonnegative(),
      total: z.number().int().nonnegative().optional(),
    })
    .optional(),
  result: z
    .object({
      scenes: z.number().int().nonnegative(),
      reused: z.array(reusedSnapshotSceneSchema).optional(),
      /** Scenes that call the API, drawn against a stand-in: labelled beside the reused ones. */
      withoutApi: z.array(z.string().min(1).max(100)).optional(),
    })
    .optional(),
  proof: identity.optional(),
  /** The server's CLI source check; older servers leave Record disabled. */
  recordable: z.boolean().optional(),
  output: z.string().optional(),
  problems: z
    .array(z.object({ path: z.string(), line: z.number().int().positive(), message: z.string() }))
    .optional(),
  problemCount: z.number().int().nonnegative().optional(),
  /** The change lives in its own checkout: no studio saves or records it; a terminal there does. */
  linked: z.boolean().optional(),
  /** That checkout is this studio's own folder. */
  here: z.boolean().optional(),
  /** That checkout is the studio's coding checkout: the prototype was approved on main. */
  coding: z.boolean().optional(),
});
export type SnapshotReply = z.infer<typeof snapshotReply>;
export const snapshotRead = z.union([
  snapshotReply,
  z.object({ status: z.literal('empty'), change: z.string() }),
  z.object({ status: z.literal('unavailable'), change: z.string(), reason: z.string() }),
]);
export type SnapshotRead = z.infer<typeof snapshotRead>;
export type SnapshotRequest =
  | { action: 'read' | 'stop'; change: string }
  | { action: 'start'; change: string; source: SnapshotReply['source'] };
export const snapshotMatches = (reply?: SnapshotReply) => reply?.recordable === true;

/** Only this closed read refusal is known; older servers sent its translated sentence. */
export function snapshotReadFailure(reason?: string) {
  switch (reason) {
    case 'ui.snapshot.readFailed':
    case 'Git could not read the saved source.':
    case 'Git no pudo leer el código guardado.':
      return 'studio.loop.snapshot.readFailed';
    default:
      return 'studio.loop.snapshot.status.unavailable';
  }
}
