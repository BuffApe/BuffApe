import type { LiveOutbox, LiveOutboxMessage } from './realtime-types.ts';

/**
 * A live session's outbox in the product's storage (REALTIME.md), so the messages no `welcome`
 * has covered outlive a reload. Storage never breaks the session: the first failure is logged
 * (its kind only, never what was stored) and the session goes on in memory.
 */
export function storedOutbox(
  storage: LiveOutbox,
  sessionId: string,
  current: () => readonly LiveOutboxMessage[],
) {
  /** Saves run one at a time, in order; changes made while one waits are written by it. */
  let saving: Promise<void> = Promise.resolve();
  let waiting = false;
  let warned = false;

  function warn(what: 'load' | 'save', error: unknown) {
    if (warned) return;
    warned = true;
    // A parse error can quote what was stored, and that is the person's text: say only its kind.
    const kind = error instanceof Error ? error.name : String(error);
    console.warn(`Live session outbox: ${what} failed (${kind}); the session goes on in memory.`);
  }

  return {
    /** The saved messages, oldest first; `undefined` when they can't be read. */
    async load(): Promise<LiveOutboxMessage[] | undefined> {
      try {
        const saved: unknown = (await storage.load(sessionId)) ?? [];
        if (resendable(saved)) return saved;
        warn('load', 'not a list of messages');
      } catch (error) {
        warn('load', error);
      }
    },
    /** Save the outbox as it is when the save runs. */
    save() {
      if (waiting) return;
      waiting = true;
      saving = saving.then(async () => {
        waiting = false;
        try {
          await storage.save(sessionId, [...current()]);
        } catch (error) {
          warn('save', error);
        }
      });
    },
  };
}

/** Messages a client can send again: each with a type, an id and a number above the one before. */
function resendable(saved: unknown): saved is LiveOutboxMessage[] {
  if (!Array.isArray(saved)) return false;
  return saved.every((message, i) => {
    const before: number = i === 0 ? 0 : saved[i - 1].seq;
    return (
      typeof message?.t === 'string' &&
      typeof message.id === 'string' &&
      Number.isInteger(message.seq) &&
      message.seq > before
    );
  });
}
