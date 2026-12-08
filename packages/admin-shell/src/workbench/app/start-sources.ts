// The start page's files, before any chat exists: what plan/sources/ already holds (a host may have
// put files there, and the idea in `.ape/start/idea.md`), adding through the server's one
// implementation and caps (the chat's), and removing before the brief starts.
import {
  type SourcesRefusal,
  type StartSource,
  type StartSourcesAnswer,
  sourcesRefusal,
  startSourcesAnswer,
} from '@buffcore/contracts/workbench';

type Post = (path: string, body: unknown, signal?: AbortSignal, wait?: false) => Promise<unknown>;

/** What an addition or a removal answers: the folder's files now, or the refusal. */
export type StartSourcesResult = { files: StartSource[] } | SourcesRefusal;

export interface StartSourcesApi {
  list: () => Promise<StartSourcesAnswer | undefined>;
  add: (
    files: readonly { path: string; data: string }[],
    cut?: readonly string[],
  ) => Promise<StartSourcesResult>;
  remove: (path: string) => Promise<StartSourcesResult>;
  /** The brief started: the host's idea file is used, so the server removes it. */
  started: () => Promise<unknown>;
}

const PATH = '/api/studio/sources';

function result(answer: unknown): StartSourcesResult {
  const files = startSourcesAnswer.safeParse(answer);
  if (files.success) return { files: files.data.files };
  return sourcesRefusal.safeParse(answer).data ?? { error: '' };
}

export function startSourcesActions(
  fetch: typeof globalThis.fetch,
  headers: HeadersInit,
  post: Post,
): StartSourcesApi {
  return {
    list: async () => {
      try {
        const res = await fetch(PATH, { headers });
        if (!res.ok) return undefined;
        return startSourcesAnswer.safeParse(await res.json()).data;
      } catch {
        return undefined;
      }
    },
    add: async (files, cut) =>
      result(await post(PATH, cut?.length ? { files, cut } : { files }, undefined, false)),
    remove: async (path) => result(await post(`${PATH}/remove`, { path }, undefined, false)),
    started: () => post(`${PATH}/started`, {}, undefined, false),
  };
}
