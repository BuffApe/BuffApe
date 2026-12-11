import { z } from 'zod';
import { milestoneKeySchema, prototypeVersionsSchema } from './approvals.ts';
import { agentsFileSchema, foundAgentSchema, LEVELS } from './workbench-agents.ts';
import { outsideStateSchema } from './workbench-outside.ts';
import { planFactsSchema } from './workbench-plan.ts';

export * from './workbench-diagnostics.ts';
export * from './workbench-plan.ts';

import { chatSchema, MAX_QUESTIONS } from './workbench-chats.ts';
import { machineSchema, viewerSchema } from './workbench-viewer.ts';
import { workFactsSchema } from './workbench-work.ts';

export { type WorkFacts, workFactsSchema } from './workbench-work.ts';

/** The facts Stack.info() and Runner.all() report today. */
export const stackInfoSchema = z.object({
  state: z.enum(['stopped', 'starting', 'running', 'stopping']),
  app: z.string(),
  admin: z.string(),
  api: z.string(),
  output: z.string().optional(),
  /** Answering ports without a child owned by this studio. */
  earlierStart: z.boolean().optional(),
  answers: z.object({ app: z.boolean(), admin: z.boolean(), api: z.boolean() }).optional(),
  /** The app answered within the last 20 seconds: read only to decide whether Take is offered. */
  appRecent: z.boolean().optional(),
  /** A local frame refusal, or an address checked for reachability only. */
  appFrame: z.enum(['blocked', 'unprobed']).optional(),
  docker: z.enum(['up', 'down', 'unknown']).optional(),
});
export const commandRunSchema = z.object({
  state: z.enum(['running', 'passed', 'failed']),
  summary: z
    .object({ key: z.string(), values: z.record(z.string(), z.number()).optional() })
    .optional(),
  output: z.string().optional(),
  /** Structured findings from a failed snapshot or comparison; absent on older servers. */
  problems: z
    .array(z.object({ path: z.string(), line: z.number().int().positive(), message: z.string() }))
    .optional(),
  problemCount: z.number().int().nonnegative().optional(),
  durationMs: z.number().optional(),
  files: z.array(z.string()).optional(),
});
/**
 * Main's snapshot proof, read-only and bound to its commit (FU28's evidence). A display only:
 * the server's release path keeps its own refusal. When `required` is false, `state` is unused.
 */
export const releaseFactSchema = z.object({
  commit: z.string(),
  required: z.boolean(),
  state: z.enum(['passed', 'failed', 'running', 'unknown']),
});
const platformSchema = z.object({
  on: z.boolean(),
  /** The store ID in the app's `app.json` (absent when it holds none). */
  id: z.string().max(200).optional(),
  /** The ID is still the generated `com.example.` one. */
  placeholder: z.boolean().optional(),
});

export const studioStateSchema = z.object({
  /** A host-owned machine boundary, supplied by the server rather than product state. */
  contained: z.boolean().optional(),
  /** The host's own launcher starts the agent's turns and applies the limits; from the server. */
  hostLaunched: z.boolean().optional(),
  /** Hosted, the signed-in person; on `ape ui`, named by the repository's Git `user.email`. */
  viewer: viewerSchema.optional(),
  machine: machineSchema.optional(),
  product: z.object({ name: z.string(), branch: z.string() }),
  appUrl: z.string().optional(),
  agents: z.object({ file: agentsFileSchema.nullable(), found: z.array(foundAgentSchema) }),
  stack: stackInfoSchema,
  runs: z.record(z.string(), commandRunSchema),
  seeds: z.array(z.string()),
  versions: z
    .array(
      prototypeVersionsSchema.extend({
        /** Display-only refusal; absent from older servers and never an approval record. */
        approvalRefusal: z.string().optional(),
        /** The milestone whose versions these are; absent on legacy rows and from older servers. */
        milestone: milestoneKeySchema.optional(),
      }),
    )
    .optional(),
  plan: planFactsSchema.optional(),
  chats: z
    .array(
      chatSchema
        .pick({
          id: true,
          title: true,
          state: true,
          agent: true,
          change: true,
          turn: true,
        })
        .extend({
          /** The step the chat belongs to (S1T); absent from older servers. */
          page: z.string().max(40).optional(),
          /** How many of the agent's questions still wait for the person (S1T): the step isn't done. */
          openQuestions: z.number().int().min(1).max(MAX_QUESTIONS).optional(),
        }),
    )
    .optional(),
  work: workFactsSchema.optional(),
  /** Registered host sources. Their data is fetched on demand. */
  outside: outsideStateSchema.optional(),
  /** Absent from older servers; the Release page then reads the checks as unknown. */
  release: releaseFactSchema.optional(),
  /**
   * The level in main's last commit, and the level in effect now (a pending downgrade in the
   * working copy limits it). Absent from older servers; the page then shows both as not confirmed.
   */
  committedLevel: z.enum(LEVELS).optional(),
  effectiveLevel: z.enum(LEVELS).optional(),
  /** "Never ask" is in effect: on in main's commit and the working copy, on Autopilot. */
  neverAsk: z.boolean().optional(),
  /** Trusted host control, independent of the viewer's right to choose agents. */
  level: z.object({ source: z.literal('host'), where: z.string() }).optional(),
  /** The phone platforms listed in `buffcore.config.ts` and their store IDs; absent when unreadable. */
  platforms: z.object({ ios: platformSchema, android: platformSchema }).optional(),
  /** The brand's app icon file (`design/app-icon.png`); null when there is none. */
  appIcon: z
    .object({ bytes: z.number().int().positive(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })
    .nullable()
    .optional(),
  /** Main's commit from which the host-controlled committed level was read. */
  levelCommit: z
    .string()
    .regex(/^[a-f0-9]{40,64}$/)
    .optional(),
  /**
   * Git-backed facts whose last read failed or is old, with the age of the last good one. Each is
   * shown as unknown (work and levels left out, release unread), never as its last healthy answer.
   * Absent when every fact is current; a fact never read yet is simply absent.
   */
  stale: z
    .array(
      z.object({
        fact: z.enum(['work', 'release', 'levels', 'unsaved', 'chats', 'branch']),
        ageSeconds: z.number().int().nonnegative(),
      }),
    )
    .optional(),
});
export type ReleaseFact = z.infer<typeof releaseFactSchema>;
export type StudioState = z.infer<typeof studioStateSchema>;
/** `neverAsk` is kept only with `auto`; absent keeps the saved choice, any other level clears it. */
export const levelBody = z.object({ level: z.enum(LEVELS), neverAsk: z.boolean().optional() });
