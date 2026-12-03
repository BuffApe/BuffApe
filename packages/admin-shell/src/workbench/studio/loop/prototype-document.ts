import {
  type FrameCause,
  PROTOTYPE_LIVENESS,
  PROTOTYPE_WAIT,
  type PrototypeDiscovery,
  prototypeHeartbeat,
  prototypeHello,
  prototypeNavigationId,
  prototypePlayer,
  prototypeReply,
} from './prototype-bridge.ts';
import { type PrototypePart, partAsker } from './prototype-part.ts';
/** What the studio asks the framed app to show: a journey at a step, or a preview data state. */
export type PrototypeShow = { journey?: string; step?: number; data?: string };
/** silent: a hello and then no reply and no beat. reply: the app's reply was refused whole (see cause). */
export type FrameFailure = 'failed' | 'cookies' | 'silent' | 'reply';
export type FrameAnswer = Partial<PrototypeDiscovery> & {
  failure?: FrameFailure;
  cause?: FrameCause;
  /** A missed deadline keeps the framed document and its private port for a late answer. */
  recoverable?: true;
};
/** A deadline seen later than this (ms) was missed by the page, not by the app. */
const LATE_SLACK = 1_000;
type Input = {
  origin: string;
  navigation: string;
  source: () => Window | null;
  publish: (answer: FrameAnswer) => void;
};

/* Event x state                  -> readiness / nonce issued / controls / deadline
 * Start/restart                   -> waiting / none / off / 11 s to hello
 * Hello, including hello again    -> waiting / fresh, revoke old port+nonce / off / 10 s
 * Reply on current hello's port   -> journeys / none / on only with heartbeat / unchanged
 * Increasing current-nonce beat   -> alive / none / on when journeys known / renew 10 s
 * Old/future/missing nonce; unordered beat; beat before hello; window beat -> unchanged
 * Never-hello replacement         -> cannot inherit the document-owned port / fail within 10 s
 * Hello + interactive forever     -> accepted while current-port beats arrive; load is irrelevant
 * Page mounted (may be late)     -> reply immediately; no animation frame or paint wait
 * Native load after hello         -> unchanged / none / current lease / unchanged
 * Waiting/alive page hidden       -> child pauses beats / deadline paused, none runs out / unchanged;
 *                                    shown again: the full window restarts (10 s, or 11 s to hello)
 * Deadline seen over 1 s late     -> (page was asleep) first time since a beat or hello: as that event,
 *                                    a new full window / unchanged / unchanged / new window;
 *                                    a second time with no beat or hello between: recoverable expiry
 * Expiry                          -> expired / keep current port+nonce / off / cancel
 * Expired + checked hello         -> waiting / fresh, revoke old port+nonce / off / 10 s
 * Expired + current-port reply    -> journeys / same nonce / off until a beat / unchanged
 * Expired + increasing port beat  -> alive / same nonce / on only with journeys / renew 10 s
 * Expired page shown              -> checked late proof revives; running app gets one fresh frame
 *                                    after 3 s grace (30 s without a show event), once per show
 * Error/refused reply or hello    -> failed / revoke port+nonce / off / cancel
 * Failed/closed + hello or beat   -> unchanged; restart needs a new session
 * Disposal                        -> closed / revoke port+nonce / off / cancel
 * Player note on that port      -> this document plays show messages (an older app sends none)
 * Later reply on that port      -> only its step caption is taken; journeys and controls unchanged
 * show() on a player document    -> kept as the wanted choice; sent on the current port once alive
 * Hello again (the app reloaded) -> the wanted choice is sent again on the new port once alive
 * show() otherwise, or failed    -> false: nothing kept, the caller reloads the frame instead
 * partAt() while alive           -> one ask on the current port; its answer (a name, a box) or none
 * partAt() otherwise; new hello  -> undefined at once; a waiting ask settles undefined (stale port)
 * A nonce is not a capability: even one copied into name/storage cannot renew via window messages.
 * Only that hello's port carries replies/beats; the app closes it and clears its nonce on pagehide.
 */
export function watchPrototypeDocument(input: Input) {
  let nonce: string | undefined;
  let port: MessagePort | undefined;
  let discovery: PrototypeDiscovery | undefined;
  let counter = 0;
  let answered = false;
  let timedOutSilently = false;
  let phase: 'waiting' | 'alive' | 'expired' | 'failed' | 'closed' = 'waiting';
  let published = false;
  /** This document said it plays show messages; the choice it should show; what was sent to it. */
  let player = false;
  let wanted: PrototypeShow | undefined;
  let sent: PrototypeShow | undefined;
  let deadline = 0;
  let timer: ReturnType<typeof setTimeout>;
  const parts = partAsker();
  const revoke = () => {
    parts.cancel();
    if (port) {
      port.onmessage = null;
      port.close();
    }
    port = undefined;
    nonce = undefined;
  };
  const fail = (failure: FrameFailure = 'failed', cause?: FrameCause) => {
    if (phase === 'closed' || phase === 'failed') return;
    phase = 'failed';
    timedOutSilently = false;
    revoke();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
    input.publish({ failure, ...(cause ? { cause } : {}) });
  };
  // A hello that never got a reply or a beat is "silent"; any other lapse is "failed".
  const lapse = () => (port && discovery === undefined && counter === 0 ? 'silent' : 'failed');
  const expire = () => {
    const failure = lapse();
    phase = 'expired';
    published = false;
    timedOutSilently = !answered;
    clearTimeout(timer);
    input.publish({ failure, recoverable: true });
  };
  // A deadline never runs out while the page is hidden (the app cannot answer or beat then):
  // it waits, and the whole window restarts when the page is shown.
  let frameWindow = 0;
  let forgiven = false;
  /**
   * True when the deadline has run out (controls are off). A deadline seen more than a
   * second late means this page itself was throttled or asleep, so the app's silence was not
   * measured: once per beat, the window starts again instead (the app beats within it if alive).
   * `due` is the timer itself saying the time is up (its clock read can be a hair early).
   */
  const lapsed = (due = false) => {
    if (phase === 'closed' || phase === 'failed' || phase === 'expired') return true;
    const now = performance.now();
    if (!due && now < deadline) return false;
    if (!forgiven && now - deadline > LATE_SLACK) {
      forgiven = true;
      renew(frameWindow);
      return false;
    }
    expire();
    return true;
  };
  const renew = (duration: number) => {
    clearTimeout(timer);
    frameWindow = duration;
    if (document.hidden) {
      deadline = Number.POSITIVE_INFINITY;
      return;
    }
    deadline = performance.now() + duration;
    timer = setTimeout(() => lapsed(true), duration);
  };
  const visibility = () => {
    if (phase === 'waiting' || phase === 'alive') renew(frameWindow);
  };
  const alive = () => {
    lapsed();
    return phase === 'alive' && discovery !== undefined;
  };
  const receive = (event: MessageEvent) => {
    if (phase === 'closed' || phase === 'failed') return;
    const target = input.source();
    const hello = prototypeHello(event, { ...input, source: target });
    if (!hello) return;
    if ('cause' in hello) return fail('reply', hello.cause);
    revoke();
    phase = 'waiting';
    counter = 0;
    forgiven = false;
    discovery = undefined;
    published = false;
    player = false;
    sent = undefined;
    nonce = prototypeNavigationId();
    port = hello.port;
    input.publish({});
    renew(PROTOTYPE_LIVENESS);
    const current = port;
    const expected = { navigation: input.navigation, document: nonce };
    current.onmessage = (message) => {
      if (port !== current || phase === 'failed' || phase === 'closed') return;
      // Expiry turns controls off, but a valid late proof on this document's port can revive it.
      lapsed();
      if (parts.receive(message.data, expected)) return;
      if (prototypePlayer(message.data, expected)) {
        player = true;
        return;
      }
      // Once the journeys are known, only a later reply is read as one; heartbeats skip that parse.
      const reply =
        discovery === undefined ||
        (typeof message.data === 'string' && message.data.includes('"ape:prototype:reply"'))
          ? prototypeReply(message.data, expected)
          : undefined;
      if (reply && discovery !== undefined) return caption(reply);
      if (reply && 'cause' in reply) return fail('reply', reply.cause);
      if (reply) {
        answered = true;
        discovery = reply.discovery;
        if (phase === 'alive') {
          published = true;
          input.publish(discovery);
          flush();
        }
        return;
      }
      const next = prototypeHeartbeat(message.data, expected);
      if (next === undefined || next <= counter) return;
      answered = true;
      forgiven = false;
      counter = next;
      phase = 'alive';
      renew(PROTOTYPE_LIVENESS);
      if (discovery !== undefined && !published) {
        published = true;
        input.publish(discovery);
      }
      flush();
    };
    current.start();
    try {
      target?.postMessage(
        JSON.stringify({
          type: 'ape:prototype:discover',
          version: 2,
          navigation: input.navigation,
          hello: hello.hello,
          document: nonce,
        }),
        hello.origin,
      );
    } catch {
      fail();
    }
  };
  /**
   * A later reply (the app re-sends one when its step changes) updates only the step caption: the
   * journeys, liveness and controls stay as the first reply and the beats made them. A refused
   * later reply is ignored, as before.
   */
  const caption = (reply: NonNullable<ReturnType<typeof prototypeReply>>) => {
    if (!discovery || !('discovery' in reply)) return;
    const { stepCaption: old, ...rest } = discovery;
    const next = reply.discovery.stepCaption;
    if (JSON.stringify(old) === JSON.stringify(next)) return;
    discovery = next ? { ...rest, stepCaption: next } : rest;
    if (published) input.publish(discovery);
  };
  /** Sends the wanted choice once to the current document, when it is alive and plays them. */
  const flush = () => {
    if (!wanted || sent === wanted || !player || !port || !nonce) return;
    if (phase !== 'alive' || discovery === undefined) return;
    const choice = wanted;
    try {
      port.postMessage(
        JSON.stringify({
          type: 'ape:prototype:show',
          version: 2,
          navigation: input.navigation,
          document: nonce,
          ...(choice.journey ? { journey: choice.journey, step: choice.step ?? 0 } : {}),
          ...(!choice.journey && choice.data ? { data: choice.data } : {}),
        }),
      );
      sent = choice;
    } catch {
      // A port that cannot carry it: the next hello's port gets the wanted choice.
    }
  };
  /**
   * Tells the app which journey and step, or which data, to show, without a reload. It goes only
   * on the private port of the document whose hello passed the origin check. The choice is kept:
   * sent now when that document is alive, else (its port gone stale while it reloads) on the next
   * hello's port. False when the session failed or closed, or the document does not play show
   * messages (an older app): the caller reloads the frame at that choice instead.
   */
  const show = (choice: PrototypeShow) => {
    if (phase === 'failed' || phase === 'closed' || !player) return false;
    wanted = choice;
    flush();
    return true;
  };
  window.addEventListener('message', receive);
  document.addEventListener('visibilitychange', visibility);
  input.publish({});
  renew(PROTOTYPE_WAIT);
  /** Asks the running app which part is at (x, y) of its page; undefined when it cannot say. */
  const partAt = (x: number, y: number): Promise<PrototypePart | undefined> =>
    port && nonce && alive()
      ? parts.ask(port, { navigation: input.navigation, document: nonce }, x, y)
      : Promise.resolve(undefined);
  return {
    alive,
    show,
    partAt,
    fail,
    timedOutSilently: () => timedOutSilently,
    close: () => {
      phase = 'closed';
      revoke();
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      document.removeEventListener('visibilitychange', visibility);
    },
  };
}
