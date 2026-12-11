import { z } from 'zod';
import { AGENT_IDS, WORK } from './workbench-agents.ts';
import { turnChoiceSchema } from './workbench-turn-choice.ts';
import { turnFactSchema } from './workbench-turn-fact.ts';

export * from './workbench-turn-choice.ts';
export * from './workbench-turn-fact.ts';

const refusalReasonSchema = z.enum(['redirect', 'monitor', 'taskOutput', 'command', 'permission']);
export type ChatRefusalReason = z.infer<typeof refusalReasonSchema>;
/**
 * The limits a person can never allow from the studio (secrets, deploys, production, push,
 * publishing, writing an approval record, and a design turn's commit on Autopilot).
 */
export const chatLimitSchema = z.enum([
  'secrets',
  'deploy',
  'push',
  'settings',
  'publish',
  'release',
  'approval',
  'commit',
]);
export type ChatLimit = z.infer<typeof chatLimitSchema>;

export const chatEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string() }),
  z.object({
    kind: z.literal('tool'),
    name: z.string(),
    target: z.string().optional(),
    id: z.string().optional(),
    verb: z.enum(['read', 'edit', 'write', 'search', 'ran', 'other']).optional(),
    targets: z.array(z.string()).optional(),
    refused: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('refused'),
    id: z.string(),
    reason: refusalReasonSchema.optional(),
    /** The studio's limits refused the call (their own sentence came back as its result). */
    limit: chatLimitSchema.optional(),
  }),
  z.object({ kind: z.literal('file'), path: z.string() }),
  z.object({ kind: z.literal('error'), message: z.string(), signedOut: z.boolean().optional() }),
  z.object({ kind: z.literal('done'), session: z.string().optional() }),
]);
export type ChatEvent = z.infer<typeof chatEventSchema>;
/** A turn asks at most this many questions, and lists at most this many choices it made. */
export const MAX_QUESTIONS = 7;
export const MAX_CHOICES = 7;
export const CHOICE_LENGTH = 300;
/** A chat remembers at most this many choices the person settled (kept or changed), newest last. */
export const MAX_SETTLED = 50;
/** Bounds of one question the agent asked: its words, why it matters, and its recommendation. */
export const QUESTION_LENGTH = 500;
export const CONTEXT_LENGTH = 300;
export const RECOMMEND_LENGTH = 120;
/**
 * One question the agent asked, with a line on why it matters or what it changes, and the answer it
 * recommends (each absent when it gave none).
 */
export const askedQuestionSchema = z.object({
  question: z.string().min(1).max(QUESTION_LENGTH),
  context: z.string().min(1).max(CONTEXT_LENGTH).optional(),
  recommend: z.string().min(1).max(RECOMMEND_LENGTH).optional(),
});
export type AskedQuestion = z.infer<typeof askedQuestionSchema>;
export const chatIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const chatSchema = z.object({
  id: chatIdSchema,
  title: z.string(),
  work: z.enum([...WORK, 'loop']),
  page: z.string(),
  change: z
    .string()
    .regex(/^C-\d{3,}$/)
    .optional(),
  agent: z.enum(AGENT_IDS),
  session: z.string().optional(),
  state: z.enum(['idle', 'running', 'failed']),
  /** Added on every read from the record; absent on older studios and before any turn. */
  turn: turnFactSchema.optional(),
  /** The agent's last turn ended asking the person this, through its own turn's ask lines. */
  waiting: z
    .object({
      /** The first question, as one line (older pages and notices read only this). */
      question: z.string().min(1).max(500),
      /**
       * Every question the turn asked, in order, each with the answer the agent recommends as
       * short words the person can click (S1T: the step's "Your turn" card asks them one by one).
       */
      questions: z.array(askedQuestionSchema).min(1).max(MAX_QUESTIONS).optional(),
      at: z.iso.datetime(),
      /** The turn record's id on the person's message that started the asking turn. */
      turn: z.string().min(1).max(128),
    })
    .optional(),
  /**
   * What the agent chose for the person in its last turn (Autopilot), each in plain words, through
   * its own turn's choice lines. `kept` once the person keeps them; a later turn replaces them.
   * `settled` carries the choices of earlier kept lists, so a later turn never asks them again.
   */
  chosen: z
    .object({
      items: z.array(z.string().min(1).max(CHOICE_LENGTH)).min(1).max(MAX_CHOICES),
      at: z.iso.datetime(),
      turn: z.string().min(1).max(128),
      kept: z.boolean().optional(),
      settled: z.array(z.string().min(1).max(CHOICE_LENGTH)).max(MAX_SETTLED).optional(),
    })
    .optional(),
  /**
   * The running turn is paused on a command outside its step's list (or a limit that needs a
   * click): the person answers Allow once, Always allow in this step, or Don't allow.
   */
  asking: z
    .object({
      id: z.uuid(),
      tool: z.string().min(1).max(80),
      command: z.string().min(1).max(2000),
      /** The programs outside the step's list, named in the card and in a refusal. */
      parts: z.array(z.string().max(300)).max(20),
      /** Only Allow once is offered: a network download, or a call no rule can name exactly. */
      once: z.boolean().optional(),
      /**
       * Why the limits could not vouch for the command, so it asks even under Never ask: its text
       * mentions a limit (`mention` names it), a pattern in it could reach one (`pattern`, with
       * `mention` naming what it could reach), or it was too long or nested to read, has a
       * here-document that never ends, feeds a shell its script on standard input, or runs text
       * as a command (`Invoke-Expression`).
       */
      unsure: z
        .object({
          why: z.enum(['mention', 'pattern', 'budget', 'heredoc', 'stdin', 'expression']),
          mention: z.string().min(1).max(80).optional(),
        })
        .optional(),
      at: z.iso.datetime(),
    })
    .optional(),
  messages: z.array(
    z.object({
      from: z.enum(['you', 'agent', 'system']),
      text: z.string(),
      detail: z.string().optional(),
      by: z.string().min(1).optional(),
      /** A person's comment on the chat: never a turn's prompt. */
      comment: z.boolean().optional(),
      /** The studio ran the turn again by itself, once, after it died before the agent began. */
      retry: z.boolean().optional(),
      /** The agent ended before it read the person's message: the composer takes the words back. */
      unsent: z.boolean().optional(),
      agent: z.enum(AGENT_IDS).optional(),
      at: z.iso.datetime(),
      /** Recorded at launch on the sender's message; a takeover has its own record. */
      turn: turnChoiceSchema.optional(),
      /** A tool call in the product's words (UX-012, 013): paths relative to the product, a shell call's command. */
      tool: z
        .object({
          verb: z.enum(['read', 'edit', 'write', 'search', 'ran', 'other']),
          targets: z.array(z.string().max(2000)).max(50),
          refused: z.boolean().optional(),
          reason: refusalReasonSchema.optional(),
          /** A limit refused this command at every level: the chat shows it can't be allowed here. */
          limit: chatLimitSchema.optional(),
        })
        .optional(),
      /** A permission the studio can't grant (UX-006): what the person may allow outside the studio. */
      permission: z
        .object({
          path: z.string(),
          setting: z.string(),
          file: z.string(),
          /** A person allowed this folder from the studio: it is in the product's local settings. */
          allowed: z.boolean().optional(),
        })
        .optional(),
      /** The turn's end (UX-050): its time measured by the studio, and the calls refused. */
      end: z
        .object({
          seconds: z.number().int().nonnegative(),
          refused: z.number().int().nonnegative().optional(),
          failed: z.boolean().optional(),
          /** A person stopped it (failed is set too, as before). */
          stopped: z.boolean().optional(),
          /** The file count is unknown when Git could not read the change checkout. */
          unsaved: z
            .object({
              count: z.number().int().positive().optional(),
            })
            .optional(),
          /** Prototype scenes whose view files the turn wrote: the reply links to each in the preview. */
          scenes: z
            .array(z.object({ key: z.string().min(1).max(100), title: z.string().max(200) }))
            .max(8)
            .optional(),
        })
        .optional(),
    }),
  ),
});
export type Chat = z.infer<typeof chatSchema>;
/** Optional historical facts are tolerant here; chatSchema and turnChoiceSchema stay strict. */
export const persistedChatSchema = chatSchema.extend({
  messages: z.array(
    chatSchema.shape.messages.element.extend({
      turn: turnChoiceSchema.optional().catch(undefined),
    }),
  ),
});
export const newChatBody = z.object({
  work: z.enum([...WORK, 'loop']),
  page: z.string().max(40),
  change: z
    .string()
    .regex(/^C-\d{3,}$/)
    .optional(),
});
export type NewChat = z.infer<typeof newChatBody>;
export const attachmentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('image'),
    type: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    data: z
      .string()
      .min(4)
      .max(5 * 1024 * 1024)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .refine((data) => data.length % 4 === 0),
  }),
  z.object({ kind: z.literal('transcript'), text: z.string().min(1).max(20_000) }),
  /** Files already brought into plan/sources/ (sourcesBody): the turn names them to the agent. */
  z.object({
    kind: z.literal('sources'),
    paths: z.array(z.string().min(1).max(500)).min(1).max(200),
  }),
]);
export type Attachment = z.infer<typeof attachmentSchema>;
/**
 * Files a person drops or picks in the planning chat, for plan/sources/: each path inside that
 * folder and its bytes in base64. The server applies the caps (200 files, 50 MB in the folder).
 */
/** The caps of a product's plan/sources/, what is already there included: the CLI and the studio read these. */
export const SOURCES_MAX_FILES = 200;
export const SOURCES_MAX_BYTES = 50 * 1024 * 1024;
export const sourcesBody = z
  .object({
    files: z
      .array(
        z
          .object({
            path: z.string().min(1).max(500),
            data: z
              .string()
              .max(70 * 1024 * 1024)
              .regex(/^[A-Za-z0-9+/]*={0,2}$/),
          })
          .strict(),
      )
      .min(1)
      .max(200),
    /** Files (paths as given) to copy without the lines that look like secrets, instead of refusing. */
    cut: z.array(z.string().min(1).max(500)).max(200).optional(),
  })
  .strict();
export const sourcesAnswer = z.object({
  added: z.array(z.string()),
  kept: z.array(z.string()),
  skipped: z.array(z.string()),
});
export type SourcesAnswer = z.infer<typeof sourcesAnswer>;
export const sendBody = z.object({
  text: z.string().min(1).max(20_000),
  attachments: z.array(attachmentSchema).max(8).optional(),
  /** The language the person reads the studio in (`ja`, `pt-BR`): the agent answers in it. */
  locale: z
    .string()
    .regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/)
    .max(35)
    .optional(),
  /** The message is a fresh reviewer's finding the person took: its turn starts no new review. */
  fresh: z.boolean().optional(),
});
export const stopBody = z.object({ confirm: z.boolean().optional() });
export const stopAnswer = z.object({ ok: z.literal(true), confirmation: z.string().optional() });
/** Keep them: the person keeps the choices the page showed, named by their `chosen.turn`. */
export const chosenKeepBody = z.strictObject({ turn: z.string().min(1).max(128) });
/** A person's click on "Allow this folder": which notice in the chat; the server reads its path. */
export const allowFolderBody = z
  .object({ at: z.number().int().nonnegative().max(100_000) })
  .strict();
/** A person's answer to the paused turn's permission card; `id` is the card's, from `asking`. */
export const permissionAnswerBody = z
  .object({ id: z.uuid(), answer: z.enum(['once', 'always', 'deny']) })
  .strict();
export const permissionAnswerReply = z.object({ ok: z.literal(true) });
export const allowFolderAnswer = z.object({ ok: z.literal(true), path: z.string() });
