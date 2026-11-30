import type { Chat } from '@buffcore/contracts/workbench';

/**
 * A turn whose record says it ended is never shown as running, whatever the stored state still
 * says. Older studios send no fact: their state stands.
 */
export function endedChat(chat: Chat): Chat {
  return chat.state === 'running' && chat.turn?.state === 'ended'
    ? { ...chat, state: chat.turn.how === 'failed' ? 'failed' : 'idle' }
    : chat;
}
