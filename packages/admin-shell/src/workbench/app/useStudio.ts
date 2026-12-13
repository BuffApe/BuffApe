import {
  chatSchema,
  levelBody,
  localTokenRefusalSchema,
  type StudioState,
  studioStateSchema,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { versionActions } from '../studio/community/version-actions.ts';
import { contentActions } from '../studio/content/actions.ts';
import { studioActions } from './actions.ts';
import { freshActions } from './fresh.ts';
import { mergePreviewRead } from './merge-preview.ts';
import { compReads } from './prototype-comp.ts';
import { prototypeHomeRead } from './prototype-home.ts';
import { prototypeScenesRead } from './prototype-scenes.ts';
import type { StudioAppProps } from './StudioApp.tsx';
import { startSourcesActions } from './start-sources.ts';
import { type Notice, studioPost, studioReadNotice, type Trouble } from './studio-post.ts';
import { usePolling } from './usePolling.ts';
import { useReadAge } from './useReadAge.ts';

// `chats` stays absent when the viewer may not read it: absent is unknown, never none.
const readableStudioSchema = studioStateSchema.extend({
  agents: studioStateSchema.shape.agents.default({ file: null, found: [] }),
  runs: studioStateSchema.shape.runs.default({}),
  seeds: studioStateSchema.shape.seeds.default([]),
  stack: studioStateSchema.shape.stack.default({ state: 'stopped', app: '', admin: '', api: '' }),
});

/** `levelsAside`: the page set this answer's level facts aside (see `setAside`), the server did not. */
export type StudioAnswer = StudioState & { stackUnconfirmed?: true; levelsAside?: true };

/** The level facts a read said, for display only: the level sheet, its chip and the pages' words. */
export interface ShownLevels {
  committed: NonNullable<StudioState['committedLevel']>;
  effective: NonNullable<StudioState['effectiveLevel']>;
  neverAsk?: boolean;
}

export function useStudio({ token, fetch = globalThis.fetch, every }: StudioAppProps) {
  const [startedAt] = useState(() => performance.now());
  // The held answer and when the studio last gave one. Expiry clears the answer; its age goes on.
  const [lastRead, setLastRead] = useState<StudioAnswer>();
  const [answeredAt, setAnsweredAt] = useState<number>();
  // When the page last came back (visible or focused). Hidden time never counts as silence: the
  // timers and reads of a hidden page are throttled or frozen, so the age counts from the return.
  const [returnedAt, setReturnedAt] = useState(0);
  const age = useReadAge(Math.max(answeredAt ?? startedAt, returnedAt));
  useEffect(() => {
    if (typeof age === 'number') setLastRead(undefined);
  }, [age]);
  // Counts level saves: an answer that began before the latest save cannot confirm the levels, nor
  // one that lands while a save is unanswered (`pending`).
  const saves = useRef(0);
  const pending = useRef(0);
  // The level facts of the last read that could confirm them; see `shown` below.
  const [held, setHeld] = useState<ShownLevels>();
  const [readFailed, setReadFailed] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [detail, setDetail] = useState<Notice>();
  const seen = useRef(new Set<string>());
  // An outcome counts as seen once it is on the page, not while its notice is being computed.
  useEffect(() => {
    for (const key of detail?.shown ?? []) seen.current.add(key);
  }, [detail]);
  const headers = useMemo(() => studioHeaders(token), [token]);
  const readScenes = useMemo(() => prototypeScenesRead(fetch, headers), [fetch, headers]);
  const readHome = useMemo(() => prototypeHomeRead(fetch, headers), [fetch, headers]);
  const readMerge = useMemo(() => mergePreviewRead(fetch, headers), [fetch, headers]);
  const readIcon = useCallback(
    async (signal: AbortSignal) => {
      const res = await fetch('/api/brand/icon', { headers, signal });
      return res.ok ? res.blob() : undefined;
    },
    [fetch, headers],
  );
  const readChat = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/chats/${id}`, { headers });
      return res.ok ? chatSchema.parse(await res.json()) : undefined;
    },
    [fetch, headers],
  );
  const read = useCallback(
    async (signal: AbortSignal) => {
      const asked = saves.current;
      const res = await fetch('/api/studio', { headers, signal });
      if (signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          const local =
            res.status === 403 &&
            localTokenRefusalSchema.safeParse(await res.json().catch(() => null)).success;
          if (signal.aborted) return;
          setLastRead(undefined);
          setTrouble(local ? 'local-token' : res.status === 401 ? 'offline' : 'refused');
        }
        throw new Error('Studio read failed');
      }
      const next = readableStudioSchema.parse(await res.json());
      if (signal.aborted) return;
      const confirms = asked === saves.current && pending.current === 0;
      setLastRead(confirms ? next : setAside(next));
      if (confirms) setHeld(levelsOf(next));
      setAnsweredAt(performance.now());
      setReadFailed(false);
      setDetail(studioReadNotice(next, seen.current));
      setTrouble(null);
    },
    [fetch, headers],
  );
  const running =
    lastRead?.chats?.some((chat) => chat.state === 'running') ||
    Object.values(lastRead?.runs ?? {}).some((run) => run.state === 'running');
  const refresh = usePolling(
    read,
    every ?? (running ? 1000 : 5000),
    () => setReadFailed(true),
    token,
    undefined,
    () => {
      setLastRead((held) => held && withoutHealth(setAside(held)));
      // A read that really failed keeps its clock: coming back must not hide an outage.
      if (!readFailed) setReturnedAt(performance.now());
    },
  );
  const t = useT();
  const offline = t('workbench.trouble.offline');
  const noAnswerYet = t('workbench.trouble.noAnswerYet');
  // A save changes what the server holds. The levels held from before it are dropped when it is
  // sent and again when it is answered (before the refresh that follows): a read that began while
  // it was pending may carry the old level, so only a read that began after the answer is kept.
  const dropLevels = useCallback(() => {
    saves.current++;
    setLastRead((held) => held && setAside(held));
  }, []);
  const sendFetch = useMemo<typeof globalThis.fetch>(
    () => (input, init) => {
      const answer = fetch(input, init);
      if (input !== '/api/level') return answer;
      pending.current++;
      const answered = () => {
        pending.current--;
        dropLevels();
      };
      void answer.then(answered, answered);
      return answer;
    },
    [fetch, dropLevels],
  );
  const send = studioPost(sendFetch, headers, refresh, setDetail, setTrouble, offline, noAnswerYet);
  const post: typeof send = (path, ...rest) => {
    if (path === '/api/level') {
      dropLevels();
      // Saving another level drops the held facts: the old level is never shown as saved. Saving
      // the same one (Never ask) keeps them; the level choice shows the switch's press meanwhile.
      const sent = levelBody.safeParse(rest[0]);
      setHeld((old) =>
        old && sent.success && sent.data.level === old.committed ? old : undefined,
      );
    }
    return send(path, ...rest);
  };
  // A real answer naming only one level invalidates both. A missed answer never replaces them.
  const state = useMemo(
    () =>
      lastRead &&
      !lastRead.levelsAside &&
      (lastRead.committedLevel === undefined || lastRead.effectiveLevel === undefined)
        ? withoutLevels(lastRead)
        : (lastRead ?? null),
    [lastRead],
  );
  // Stale approvals still cannot authorize coding.
  const gate = state && readFailed ? { ...state, versions: undefined } : state;
  const actions = studioActions(
    post,
    readScenes,
    readHome,
    readMerge,
    readChat,
    readIcon,
    (found) => {
      // A check and a poll publish into the same state in the order their answers arrive.
      setLastRead((held) => held && { ...held, agents: { ...held.agents, found } });
    },
  );
  actions.fresh = freshActions(fetch, headers, post);
  actions.startSources = startSourcesActions(fetch, headers, post);
  // One identity across renders: the Content place reads again only when it changes.
  actions.content = useMemo(() => contentActions(fetch, headers), [fetch, headers]);
  actions.version = useMemo(() => versionActions(fetch, headers), [fetch, headers]);
  // The comp's reads keep one identity; its approval posts through the latest `send`.
  const latestSend = useRef(send);
  latestSend.current = send;
  const comp = useMemo(
    () => compReads(fetch, headers, (path, body) => latestSend.current(path, body)),
    [fetch, headers],
  );
  // Display only, never authorization (that reads `state`, without them): a read the page set
  // aside shows the levels the last confirming read said, until a newer read says; a failed read
  // shows none, and so does an answer without them.
  const shown = !state
    ? undefined
    : !state.levelsAside
      ? levelsOf(state)
      : readFailed
        ? undefined
        : held;
  return {
    state,
    levels: shown,
    gate,
    readFailed,
    // The first read failed (rejected, a server error or timed out): the studio is not heard from yet.
    unreached: readFailed && answeredAt === undefined,
    age,
    trouble,
    detail,
    actions: { ...actions, comp },
  };
}

function withoutLevels(state: StudioAnswer): StudioAnswer {
  return { ...state, committedLevel: undefined, effectiveLevel: undefined };
}

/**
 * An answer that cannot confirm the levels: it began before a level save, landed while one was
 * unanswered, or is held from before the page came back. Its levels and Never ask are not used.
 */
function setAside(state: StudioAnswer): StudioAnswer {
  return { ...withoutLevels(state), neverAsk: undefined, levelsAside: true };
}

function levelsOf(state: StudioAnswer): ShownLevels | undefined {
  const { committedLevel: committed, effectiveLevel: effective, neverAsk } = state;
  if (committed === undefined || effective === undefined) return undefined;
  return { committed, effective, ...(neverAsk && { neverAsk }) };
}

function withoutHealth(state: StudioAnswer): StudioAnswer {
  const { app, admin, api, output } = state.stack;
  return {
    ...state,
    appUrl: undefined,
    stackUnconfirmed: true,
    stack: { state: state.stack.state, app, admin, api, output },
  };
}

function studioHeaders(token: string) {
  return { 'content-type': 'application/json', [workbenchApi.tokenHeader]: token };
}
