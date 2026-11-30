import {
  type PrototypeScenesReply,
  prototypeScenesReplySchema,
  workbenchApi,
} from '@buffcore/contracts/workbench';

/** An authenticated, on-demand GET; this never refreshes the state poll. */
export function prototypeScenesRead(
  fetch: typeof globalThis.fetch,
  headers: Record<string, string>,
) {
  return async (signal?: AbortSignal): Promise<PrototypeScenesReply> => {
    try {
      const response = await fetch(workbenchApi.prototypeScenes, { headers, signal });
      if (response.status === 403) return { ok: false, reason: 'refused' };
      if (!response.ok) return { ok: false, reason: 'failed' };
      return prototypeScenesReplySchema.parse(await response.json());
    } catch {
      return { ok: false, reason: 'failed' };
    }
  };
}
