/** What a live session does when the device's network goes and comes back. */
export interface NetworkHandlers {
  offline(): void;
  online(): void;
}

type Events = Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>>;

/**
 * Follow the device's network where the platform reports it: the web's `offline` and `online`
 * events. React Native reports nothing here yet (NetInfo would). Returns a
 * function that stops following.
 */
export function watchNetwork(handlers: NetworkHandlers): () => void {
  const events = globalThis as Events;
  const { offline, online } = handlers;
  events.addEventListener?.('offline', offline);
  events.addEventListener?.('online', online);
  return () => {
    events.removeEventListener?.('offline', offline);
    events.removeEventListener?.('online', online);
  };
}
