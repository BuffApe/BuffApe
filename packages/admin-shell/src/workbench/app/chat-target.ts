import type { Chat, NewChat, StudioState } from '@buffcore/contracts/workbench';
import { useRef } from 'react';
import type { StudioPage } from '../studio/types.ts';
import type { StudioActions } from './actions.ts';
import { chatFor } from './chat.ts';
import { codingPrerequisite } from './work.ts';

/** A double press shares creation, even before polling lists the new conversation. */
export function useChatTarget(
  state: StudioState | null,
  actions: StudioActions,
  select: (page: string, id: string, change?: string) => void,
  generation: { current: number },
) {
  const pending = useRef(new Map<string, Promise<Chat | undefined>>());
  const created = useRef(new Map<string, string>());
  const latest = useRef(state);
  latest.current = state;
  return async (body: NewChat, text: string, fresh?: boolean, quiet?: boolean) => {
    const started = generation.current;
    const prerequisite = codingPrerequisite(state, body.change);
    if (body.work === 'coding' && prerequisite.status !== 'ready') return false;
    const key = JSON.stringify([body.page, body.change]);
    let id =
      created.current.get(key) ??
      (state && chatFor(state, body.page as StudioPage, body.change)?.id);
    if (!id) {
      if (!pending.current.has(key)) pending.current.set(key, actions.newChat(body));
      try {
        id = (await pending.current.get(key))?.id;
        if (started !== generation.current) return false;
        if (id) created.current.set(key, id);
      } finally {
        pending.current.delete(key);
      }
    }
    if (!id) return false;
    if (body.work === 'coding') {
      const current = codingPrerequisite(latest.current, body.change);
      if (
        current.status !== 'ready' ||
        current.version !== prerequisite.version ||
        started !== generation.current
      )
        return false;
    }
    const sent = await (quiet
      ? actions.send(id, text, undefined, undefined, fresh, true)
      : fresh
        ? actions.send(id, text, undefined, undefined, true)
        : actions.send(id, text));
    if (started !== generation.current) return false;
    // A new chat can have a refusal to show before the studio poll lists it.
    select(body.page, id, body.change);
    return sent;
  };
}
