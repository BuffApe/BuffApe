import type { T } from '@buffcore/i18n';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { previewData, previewSeed, readyMessage } from './home-bridge.ts';
import { prototypeInbox } from './home-challenge.ts';
import { watchPrototypeHeartbeat } from './home-heartbeat.ts';
import type { PrototypeShow } from './home-show.ts';
import type { PrototypeHomeState, PrototypePlay, PrototypePreviewData } from './home-types.ts';

/** The current hello's port carries only public discovery and liveness; it grants no action. */
export function usePrototypeReady<State extends string>(
  embedded: boolean,
  journeys: readonly {
    key: string;
    title: string;
    role?: string;
    steps: readonly { caption: string }[];
  }[],
  t: T,
  preview?: Partial<Record<PrototypePreviewData, State>>,
  states?: readonly PrototypeHomeState<State>[],
  play?: PrototypePlay | null,
) {
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || !embedded) return;
    const inbox = prototypeInbox();
    if (!inbox) return;
    let stop = () => {};
    const reply = (nonce: string) => {
      const data =
        preview &&
        states &&
        previewData.filter((choice) => previewSeed(states, preview, choice) !== undefined);
      const caption =
        play && journeys.find((journey) => journey.key === play.key)?.steps[play.step]?.caption;
      const text = caption && t(caption).trim().slice(0, 480);
      const message = readyMessage(
        inbox.navigation,
        journeys,
        t,
        nonce,
        data,
        play && text ? { ...play, text } : undefined,
      );
      // Discovery proves the mounted sample app, not a paint. Hidden desktop panes may never
      // get animation frames, even when document.hidden is false. Snapshots have their own browser.
      if (inbox.nonce !== nonce) return;
      stop();
      // In the studio's preview, first say this home plays the studio's show messages.
      if (preview)
        inbox.port.postMessage(
          JSON.stringify({
            type: 'ape:prototype:player',
            version: 2,
            navigation: inbox.navigation,
            document: nonce,
          }),
        );
      inbox.port.postMessage(message);
      stop = watchPrototypeHeartbeat(inbox, nonce);
    };
    inbox.reply = reply;
    if (inbox.nonce) reply(inbox.nonce);
    return () => {
      if (inbox.reply === reply) inbox.reply = undefined;
      stop();
    };
  }, [embedded, journeys, t, preview, states, play]);
}

/** While the studio's preview drives the player, take its show messages on the private port. */
export function usePrototypePlayer(enabled: boolean, onShow: (choice: PrototypeShow) => void) {
  const latest = useRef(onShow);
  latest.current = onShow;
  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled) return;
    const inbox = prototypeInbox();
    if (!inbox) return;
    const show = (choice: PrototypeShow) => latest.current(choice);
    inbox.show = show;
    return () => {
      if (inbox.show === show) inbox.show = undefined;
    };
  }, [enabled]);
}
