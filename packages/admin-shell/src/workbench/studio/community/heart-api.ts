// The heart's link to the studio's own server (`/api/heart`): the run's token and fetch, given by
// the studio app only where the heart belongs (the local studio), and the first win's signal.
import {
  type HeartBody,
  type HeartReply,
  heartApi,
  heartReply,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { createContext, useContext } from 'react';

export interface HeartLinkValue {
  token: string;
  fetch: typeof globalThis.fetch;
}

/** Absent, the heart draws nothing and asks nothing (tests, scenes, a hosted studio). */
export const HeartLink = createContext<HeartLinkValue | undefined>(undefined);
export const useHeartLink = () => useContext(HeartLink);

/** Read the heart (no body) or record an answer; undefined when the server refused or was away. */
export async function heartCall(
  { token, fetch }: HeartLinkValue,
  body?: HeartBody,
): Promise<HeartReply | undefined> {
  try {
    const res = await fetch(heartApi, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', [workbenchApi.tokenHeader]: token },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (!res.ok) return undefined;
    return heartReply.parse(await res.json());
  } catch {
    return undefined;
  }
}

let won = false;
let listener: (() => void) | undefined;

/** The person's app opened in the preview: the first time ever, the heart shows its dot. */
export function heartWin() {
  if (won) return;
  won = true;
  listener?.();
}

/** Hear the win once, now if it already happened; returns the way to stop listening. */
export function onHeartWin(heard: () => void): () => void {
  listener = heard;
  if (won) heard();
  return () => {
    if (listener === heard) listener = undefined;
  };
}
