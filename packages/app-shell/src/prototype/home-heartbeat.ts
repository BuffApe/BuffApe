import type { PrototypeInbox } from './home-challenge.ts';

export const PROTOTYPE_HEARTBEAT_PERIOD = 3_000;

/** One document's proof. Hidden pauses; visible resumes; pagehide and cleanup stop permanently. */
export function watchPrototypeHeartbeat(inbox: PrototypeInbox, nonce: string) {
  let closed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const beat = () => {
    if (closed || document.hidden || inbox.nonce !== nonce) return;
    if (inbox.counter === Number.MAX_SAFE_INTEGER) return close();
    inbox.port.postMessage(
      JSON.stringify({
        type: 'ape:prototype:heartbeat',
        version: 2,
        navigation: inbox.navigation,
        document: nonce,
        counter: ++inbox.counter,
      }),
    );
  };
  const visibility = () => {
    clearInterval(timer);
    timer = undefined;
    if (!closed && !document.hidden) {
      timer = setInterval(beat, PROTOTYPE_HEARTBEAT_PERIOD);
      beat();
    }
  };
  const close = () => {
    closed = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', close);
  };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', close);
  visibility();
  return close;
}
