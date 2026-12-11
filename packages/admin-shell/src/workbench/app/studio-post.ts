// The studio's POSTs: one door's answer becomes a page-wide trouble or a notice under its chat.
import { localTokenRefusalSchema, type StudioState } from '@buffcore/contracts/workbench';

export type Trouble = 'offline' | 'refused' | 'local-token';

export interface Notice {
  text: string;
  chat?: string;
  busy?: boolean;
  /** Put there by a host merge, so the next read may replace it: a wait, or what came of one. */
  merge?: 'waiting' | 'outcome';
  /** With a wait shown beside it: the outcome's own text, which stays when the wait ends. */
  kept?: string;
  /** The outcomes this notice puts on the page; the container marks them seen once it is shown. */
  shown?: string[];
}

const mergeKey = (merge: { change: string; head: string; kind: string }) =>
  `${merge.change}:${merge.head}:${merge.kind}`;

/**
 * Server-localized sentences about the host's merges; React escapes them as plain text. The studio
 * keeps no waiting state of its own. An outcome keeps its text until a newer outcome arrives or the
 * person acts again; waiting lines the server lists are shown beside it, never in its place. The
 * function is pure: `shown` names the outcomes it put on the page for the container to mark seen.
 */
export function studioReadNotice(
  next: StudioState,
  seen: ReadonlySet<string>,
): (notice: Notice | undefined) => Notice | undefined {
  const merges = next.work?.merges ?? [];
  return (notice) => {
    const current =
      notice?.busy &&
      !next.chats?.some((chat) => chat.id === notice.chat && chat.state === 'running')
        ? undefined
        : notice;
    if (current && !current.merge) return current;
    const fresh = merges.filter((merge) => merge.kind !== 'waiting' && !seen.has(mergeKey(merge)));
    const outcome = fresh.length
      ? fresh.map((merge) => merge.detail).join(' ')
      : current?.merge === 'outcome'
        ? current.text
        : current?.kept;
    const waiting = merges.filter((merge) => merge.kind === 'waiting').map((merge) => merge.detail);
    if (!outcome && !waiting.length) return undefined;
    const shown = fresh.length ? fresh.map(mergeKey) : (current?.shown ?? []);
    return {
      text: [outcome, ...waiting].filter(Boolean).join(' '),
      merge: waiting.length ? 'waiting' : 'outcome',
      ...(outcome && waiting.length ? { kept: outcome } : {}),
      ...(shown.length ? { shown } : {}),
    };
  };
}

/**
 * How long a POST may go unanswered before its button comes back: a generous bound for a connection
 * that died, not a promise that the server has stopped. Some work behind a POST has no limit of its
 * own: a merge's checks, and a send's catch-up, worktree add and first install before its turn
 * starts. A later press still cannot start that work twice, because the server refuses it while the
 * first is at work: a merge per change (`beginLocalMerge`, through `personMerge`'s `beforeLock`, and
 * `change.merge.busy`), a turn per working tree (`reserveTurn`, a 409), a save per project
 * (`withStudioSave`), and a run or snapshot that is running (`runner.run`, `sessions.busy`).
 */
export const POST_LIMIT_MS = 11 * 60_000;

export function studioPost(
  fetch: typeof globalThis.fetch,
  headers: Record<string, string>,
  read: () => Promise<void>,
  setDetail: (update: (notice: Notice | undefined) => Notice | undefined) => void,
  setTrouble: (trouble: Trouble) => void,
  offline: string,
  /** Said when the limit ends a request: the server may still be at work on it. */
  noAnswerYet: string,
  limit = POST_LIMIT_MS,
) {
  /**
   * No answer in time: the page says so, and the button comes back only after a fresh read, so
   * whatever the request did reach the server (a new chat, a running turn) is on the page first.
   */
  async function unanswered(path: string, quiet?: boolean) {
    if (!quiet) setDetail(() => ({ text: noAnswerYet, chat: chatNotice(path) }));
    await read().catch(() => undefined);
    return undefined;
  }

  return async (
    path: string,
    body: unknown,
    signal?: AbortSignal,
    waitForRefresh = true,
    match?: string,
    /** The caller words its own refusal (the step's card): no page-wide notice. */
    quiet?: boolean,
  ) => {
    if (signal?.aborted) return;
    // The caller's signal, or the limit: whichever comes first ends a request with no answer.
    const clock = new AbortController();
    const end = () => clock.abort();
    const timer = setTimeout(end, limit);
    signal?.addEventListener('abort', end);
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: match ? { ...headers, 'if-match': `"${match}"` } : headers,
        body: JSON.stringify(body),
        signal: clock.signal,
      });
      if (signal?.aborted) return;
      const result = await res.json();
      clearTimeout(timer);
      if (signal?.aborted) return;
      if (
        !res.ok ||
        (path.startsWith('/api/chats/') && path.endsWith('/send') && result?.ok !== true)
      ) {
        // These panels own their refusals.
        if (path === '/api/agents/check') return;
        if (path === '/api/prototype/snapshot') return res.status < 500 ? result : undefined;
        if (res.status === 403 && localTokenRefusalSchema.safeParse(result).success)
          return setTrouble('local-token');
        if (quiet) return typeof result?.error === 'string' ? result : undefined;
        const id = (body as { id?: unknown } | null)?.id;
        if (
          path === '/api/brand/icon' ||
          path.endsWith('/allow-folder') ||
          path.endsWith('/permission') ||
          // The step's card retries a busy answer itself; a refusal never reads as offline.
          path.endsWith('/chosen/keep') ||
          path.startsWith('/api/fresh/') ||
          // The review switch says its own refusal beside itself (a busy save, say).
          path === '/api/agents/review' ||
          (path === '/api/run' && typeof id === 'string' && /^(?:enable|disable):/.test(id))
        )
          // Only a refusal sentence is shown; any other failed answer is a failure the page words.
          return typeof result?.error === 'string' ? result : undefined;
        // The level sheet tells its own refusal; a page-wide sentence would outlive the choice.
        if (path !== '/api/level')
          setDetail(() => failureNotice(path, result ?? {}, res.status, offline));
        // A busy save changed no agent setting: its sentence above says so, never offline.
        if (path === '/api/agents' && res.status === 409) return result;
        if (path === '/api/worktree' && result.reason === 'conflict') {
          await read();
          return result;
        }
        if (designAnswer(path, body)) {
          // A level answer that says "not saved" or "partly saved" reads beside the levels the
          // server now reports, never beside the ones from before the save.
          if (path === '/api/level') await read();
          return result;
        }
        const mergeDoor = path === '/api/merge' || path === '/api/merge/withdraw';
        if (mergeDoor && res.status === 409 && typeof result.detail === 'string') {
          await read();
          return result;
        }
        if (path === '/api/worktree' || path.startsWith('/api/chats')) return;
        return setTrouble(res.status === 403 ? 'refused' : 'offline');
      }
      // These reads update their own views. The studio poll picks up the server's latest facts.
      if (path === '/api/prototype/snapshot' || path === '/api/agents/check') return result;
      // A successful send clears only its chat's refusal; other doors clear notices.
      successfulNotice(path, result, res.status, setDetail);
      if (waitForRefresh) await read();
      else
        void Promise.resolve()
          .then(read)
          .catch(() => setTrouble('offline'));
      if (!signal?.aborted) return result;
    } catch {
      if (clock.signal.aborted && !signal?.aborted) return unanswered(path, quiet);
      // The card says its own send did not go; the next read says whether the studio is offline.
      if (signal?.aborted || path === '/api/agents/check' || quiet) return;
      // An interrupted send keeps its sentence until a later send to that chat succeeds; a
      // page-wide notice would be cleared by the next poll before the person could read it.
      const chat = chatNotice(path);
      if (chat) setDetail(() => ({ text: offline, chat }));
      else setTrouble('offline');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', end);
    }
  };
}

function successfulNotice(
  path: string,
  result: { detail?: unknown },
  status: number,
  setDetail: (update: (notice: Notice | undefined) => Notice | undefined) => void,
) {
  const sent = /^\/api\/chats\/([^/]+)\/send$/.exec(path)?.[1];
  if (
    (path === '/api/merge' || path === '/api/merge/withdraw') &&
    typeof result.detail === 'string'
  )
    setDetail(() => ({
      text: result.detail as string,
      merge: status === 202 ? 'waiting' : 'outcome',
    }));
  else if (!path.startsWith('/api/chats')) setDetail(() => undefined);
  else if (sent) setDetail((notice) => (notice?.chat === sent ? undefined : notice));
}

function chatNotice(path: string) {
  return /^\/api\/chats\/([^/]+)\/(?:send|stop)$/.exec(path)?.[1];
}

function failureNotice(
  path: string,
  result: { error?: unknown; detail?: unknown },
  status: number,
  offline: string,
): Notice {
  const text =
    typeof result.error === 'string'
      ? result.error
      : typeof result.detail === 'string'
        ? result.detail
        : offline;
  return {
    text,
    chat: chatNotice(path),
    busy: path.endsWith('/send') && status === 409,
    ...((path === '/api/merge' || path === '/api/merge/withdraw') && status === 409
      ? { merge: 'outcome' as const }
      : {}),
  };
}

function designAnswer(path: string, body: unknown): boolean {
  if (path === '/api/approve' || path === '/api/save' || path === '/api/level') return true;
  const id = body && typeof body === 'object' ? (body as { id?: unknown }).id : undefined;
  return path === '/api/run' && typeof id === 'string' && id.startsWith('version:');
}
