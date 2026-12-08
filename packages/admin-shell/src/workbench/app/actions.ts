import { approvalSchema } from '@buffcore/contracts/approvals';
import {
  type AgentAssignment,
  type Attachment,
  allowFolderAnswer,
  type Chat,
  chatSchema,
  type FoundAgent,
  foundAgentSchema,
  type LEVELS,
  type MarkBuiltBody,
  type MarkShotBody,
  type MergePreview,
  markShotAnswer,
  type NewChat,
  type PrototypeScenesReply,
  permissionAnswerReply,
  type SourcesAnswer,
  sourcesAnswer,
  stopAnswer,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { z } from 'zod';
import { readBytes } from '../studio/loop/icon-check.ts';
import type { StudioPage } from '../studio/types.ts';
import type { ServerForm } from '../types.ts';
import type { FirstRead } from './first-read.ts';
import type { FreshActions } from './fresh.ts';
import { type SnapshotRead, type SnapshotRequest, snapshotRead } from './prototype-snapshot.ts';
import type { QuestionChoice } from './question-choices.ts';
import type { StartSourcesApi } from './start-sources.ts';

const actionRefusal = z.object({ error: z.string() });
const checkedAgents = z.object({ found: foundAgentSchema.array() });
const sendAck = z.object({ ok: z.literal(true) });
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

function readSaveResult(answer: unknown): SaveResult {
  const result = saveResult.safeParse(answer);
  const refused = actionRefusal.safeParse(answer);
  return result.success
    ? result.data
    : { ok: false, ...(refused.success ? { detail: refused.data.error } : {}) };
}

export interface StudioActions {
  prototypeHome?: import('./prototype-home.ts').HomeRead;
  snapshot?: (request: SnapshotRequest, signal?: AbortSignal) => Promise<SnapshotRead | undefined>;
  checkAgents?: (signal?: AbortSignal) => Promise<FoundAgent[] | undefined>;
  prototypeScenes?: (signal?: AbortSignal) => Promise<PrototypeScenesReply>;
  go?: (page: StudioPage) => void;
  readIcon?: (signal: AbortSignal) => Promise<Blob | undefined>;
  /** The comp's reads and its approval (`prototype-comp.ts`). */
  comp?: import('./prototype-comp.ts').CompReads;
  uploadIcon?: (file: File) => Promise<unknown>;
  run: (id: string, server?: ServerForm) => unknown;
  stack: (action: 'start' | 'stop') => void;
  level: (level: (typeof LEVELS)[number], neverAsk?: boolean) => void;
  /** A person's answer to the paused turn's card: true, or the refusal sentence. */
  answerPermission?: (
    chat: string,
    card: string,
    answer: 'once' | 'always' | 'deny',
  ) => Promise<true | string>;
  approvePrototype?: (change: string, version: number) => unknown;
  /** A person reopens an AI approval (S4). */
  reopenPrototype?: (change: string) => unknown;
  /** Structure's Which surface comes first, written into the structure file's header. */
  chooseSurface?: (surface: 'desktop' | 'phone') => unknown;
  approvePlaces?: (change: string, revision: string) => unknown;
  approve?: (direction: string, fingerprint: string) => unknown;
  approveRelease?: (id: string, server: ServerForm) => Promise<unknown>;
  catchUp?: (change: string) => Promise<unknown>;
  send: (
    id: string,
    text: string,
    waitForRefresh?: false,
    attachments?: readonly Attachment[],
  ) => Promise<boolean>;
  /** A picture of the running app at one screen and device, with its marks drawn. */
  markShot?: (body: MarkShotBody) => Promise<Attachment | undefined>;
  newChat: (body: NewChat) => Promise<Chat | undefined>;
  /** A person's "Allow this folder" on the chat's notice at `at`: true, or the refusal sentence. */
  allowFolder?: (id: string, at: number) => Promise<true | string>;
  /** Files for plan/sources/ from a planning chat: what was added, or the refusal sentence. */
  sources?: (
    id: string,
    files: readonly { path: string; data: string }[],
  ) => Promise<SourcesAnswer | string>;
  /** The platforms a chat's card picked, kept across renders and read once by Setup. */
  platformsWanted?: { current?: { ios: boolean; android: boolean } };
  stop: (
    id: string,
    confirm?: boolean,
    signal?: AbortSignal,
  ) => Promise<import('zod').infer<typeof stopAnswer> | undefined>;
  answerInChat?: (question: string, key?: string) => void;
  chooseQuestion?: (question: string, number?: number) => void;
  questionChoices?: Record<string, QuestionChoice>;
  questionBusy?: boolean;
  setAgents: (assignment: AgentAssignment) => void;
  merge: (change: string) => Promise<unknown>;
  markBuilt?: (change: string, version: number, commit: string) => Promise<SaveResult>;
  previewMerge?: (change: string, signal: AbortSignal) => Promise<MergePreview | undefined>;
  /** Sends a stopped turn's last message again, as the panel's Retry does. */
  retryTurn?: (chat: string) => Promise<unknown>;
  holdMerges?: (held: boolean) => Promise<unknown>;
  /** Ends a wait the host never answered (a person's own choice). */
  withdrawMerge?: (change: string) => Promise<unknown>;
  removeWorktree: (change: string) => Promise<unknown>;
  /** A fresh agent's turns: the review before Save and the critique (fresh.ts). */
  fresh?: FreshActions;
  /** The start page's files in plan/sources/, before any chat (start-sources.ts). */
  startSources?: StartSourcesApi;
  /** The agent's first read of brought files, from the brief's chat (first-read.ts). */
  firstRead?: FirstRead;
  save: (
    step: SaveStep,
    fingerprint?: string,
    files?: readonly string[],
    change?: string,
  ) => Promise<SaveResult>;
}

/** The same commands as the old workbench; only the view changes. */
export function studioActions(
  post: (
    path: string,
    body: unknown,
    signal?: AbortSignal,
    waitForRefresh?: false,
    match?: string,
  ) => Promise<unknown>,
  prototypeScenes?: StudioActions['prototypeScenes'],
  prototypeHome?: StudioActions['prototypeHome'],
  previewMerge?: StudioActions['previewMerge'],
  readChat?: (id: string) => Promise<Chat | undefined>,
  readIcon?: StudioActions['readIcon'],
  onAgentsChecked?: (found: FoundAgent[]) => void,
): StudioActions {
  return {
    snapshot: async (request, signal) => {
      const answer = await (signal
        ? post('/api/prototype/snapshot', request, signal)
        : post('/api/prototype/snapshot', request));
      const result = snapshotRead.safeParse(answer);
      if (result.success) return result.data;
      const refusal = actionRefusal.safeParse(answer);
      return refusal.success
        ? { status: 'unavailable', change: request.change, reason: refusal.data.error }
        : undefined;
    },
    checkAgents: async (signal) => {
      const answer = checkedAgents.safeParse(await post('/api/agents/check', {}, signal));
      if (signal?.aborted || !answer.success) return;
      onAgentsChecked?.(answer.data.found);
      return answer.data.found;
    },
    prototypeScenes,
    prototypeHome,
    readIcon,
    uploadIcon: async (file) => {
      const bytes = await readBytes(file);
      const data = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
      return post('/api/brand/icon', { data });
    },
    run: (id, server) => post('/api/run', { id, ...(server ? { server } : {}) }),
    stack: (action) => post('/api/stack', { action }),
    level: (level, neverAsk) =>
      post('/api/level', neverAsk === undefined ? { level } : { level, neverAsk }),
    answerPermission: async (chat, id, answer) => {
      const reply = await post(`/api/chats/${chat}/permission`, { id, answer }, undefined, false);
      if (permissionAnswerReply.safeParse(reply).success) return true;
      return studioRefusal(reply) ?? '';
    },
    approvePrototype: (change, version) =>
      post('/api/approve', { kind: 'prototype', change, version }),
    reopenPrototype: (change) => post('/api/prototype/reopen', { change }),
    chooseSurface: (surface) => post('/api/structure/surface', { surface }),
    approvePlaces: (change, revision) =>
      post('/api/approve', { kind: 'places', change }, undefined, undefined, revision),
    approve: (direction, fingerprint) =>
      post('/api/approve', { kind: 'brand', direction, fingerprint }),
    approveRelease: async (id, server) => {
      const signed = approvalSchema.safeParse(await post('/api/approve', { kind: 'release' }));
      if (signed.success && signed.data.kind === 'release') return post('/api/run', { id, server });
    },
    catchUp: (change) => post('/api/worktree', { change, action: 'catch-up' }),
    send: async (id, text, waitForRefresh, attachments) => {
      const path = `/api/chats/${id}/send`;
      // The agent answers in the language the studio shows (English and pseudo-locales need none).
      const lang = globalThis.document?.documentElement.lang ?? '';
      const locale = lang && !/^en(?:-|$)|-X[A-Z]$/.test(lang) ? { locale: lang } : {};
      const body = attachments?.length ? { text, attachments, ...locale } : { text, ...locale };
      const answer = await (waitForRefresh === false
        ? post(path, body, undefined, false)
        : post(path, body));
      return sendAck.safeParse(answer).success;
    },
    markShot: async (body) => {
      const answer = markShotAnswer.safeParse(
        await post(workbenchApi.prototypeShot, body, undefined, false),
      );
      return answer.success ? { kind: 'image', ...answer.data } : undefined;
    },
    sources: async (id, files) => {
      const answer = await post(`/api/chats/${id}/sources`, { files }, undefined, false);
      const added = sourcesAnswer.safeParse(answer);
      return added.success ? added.data : (studioRefusal(answer) ?? '');
    },
    allowFolder: async (id, at) => {
      const answer = await post(`/api/chats/${id}/allow-folder`, { at }, undefined, false);
      if (allowFolderAnswer.safeParse(answer).success) return true;
      return studioRefusal(answer) ?? '';
    },
    newChat: async (body) => {
      const result = await post('/api/chats', body);
      return result === undefined ? undefined : chatSchema.parse(result);
    },
    stop: async (id, confirm, signal) => {
      const path = `/api/chats/${id}/stop`;
      const body = confirm ? { confirm: true } : {};
      const result = stopAnswer.safeParse(
        await (signal ? post(path, body, signal) : post(path, body)),
      );
      return result.success ? result.data : undefined;
    },
    setAgents: (assignment) => void post('/api/agents', assignment),
    merge: (change) => post('/api/merge', { change }),
    markBuilt: async (change, version, commit) =>
      readSaveResult(
        await post('/api/save', {
          step: 'mark-built',
          change,
          version,
          commit,
        } satisfies MarkBuiltBody),
      ),
    previewMerge,
    retryTurn: readChat
      ? async (id) => {
          const text = (await readChat(id))?.messages.findLast(
            (m) => m.from === 'you' && !m.comment,
          )?.text;
          return text ? post(`/api/chats/${id}/send`, { text }) : undefined;
        }
      : undefined,
    holdMerges: (held) => post(workbenchApi.mergeHold, { held }),
    withdrawMerge: (change) => post('/api/merge/withdraw', { change }),
    removeWorktree: (change) => post('/api/worktree', { change, action: 'remove' }),
    save: async (step, fingerprint, files, change) => {
      const answer = await post('/api/save', {
        step,
        ...(change && /^C-\d{3,}$/.test(change) ? { change } : {}),
        ...(fingerprint ? { fingerprint } : {}),
        ...(files ? { files } : {}),
      });
      return readSaveResult(answer);
    },
  };
}
