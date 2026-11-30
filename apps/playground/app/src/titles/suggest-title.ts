// "Suggest a title" on Notes, without React: the member types a note, the live session asks for a
// title and streams it back. When AI is off the plain title says so, and while the session
// reconnects the control says that (REALTIME.md: the page always works). `use-suggest-title.ts`
// wires it to the screen.
import type { WsMessage } from '@buffcore/contracts';
import type { LiveState } from '@buffcore/sdk';
import { titleAsk, type titleDone, type titlePiece } from '../../../src/modules/notes/contract.ts';
import type { SuggestTitleProps } from '../screens/SuggestTitleView.tsx';

/** What the control shows (the screen adds `onPress` and `disabled`). */
export type SuggestTitleShown = Omit<SuggestTitleProps, 'onPress' | 'disabled'>;

type ServerMessage = WsMessage<typeof titlePiece> | WsMessage<typeof titleDone>;

/** The live session as the control uses it (`startLiveSession` from `@buffcore/sdk`). */
export interface TitleSession {
  send(def: typeof titleAsk, fields: { text: string }): void;
  close(): void;
}

export interface SuggestTitleOptions {
  /** Starts the live session (on the first press), reporting what arrives and its state. */
  live: (on: { onMessage(m: ServerMessage): void; onState(s: LiveState): void }) => TitleSession;
  onChange: (shown: SuggestTitleShown) => void;
}

export function createSuggestTitle(options: SuggestTitleOptions) {
  let shown: SuggestTitleShown = { state: 'idle' };
  const notices = { ai: false, live: false };
  let session: TitleSession | undefined;
  let pieces = '';

  function show(change: Partial<SuggestTitleShown>) {
    // What the member must act on first: the connection, then the last title.
    const notice = notices.live ? 'reconnecting' : notices.ai ? 'ai_off' : undefined;
    shown = { ...shown, ...change, notice };
    if (!notice) delete shown.notice;
    options.onChange(shown);
  }

  function onMessage(message: ServerMessage) {
    if (message.t === 'title.piece') {
      pieces += message.text;
      show({ title: pieces });
      return;
    }
    pieces = '';
    notices.ai = message.fallback;
    show({ state: 'idle', title: message.title });
  }

  /** The session, made on the first press and kept until `dispose`. */
  function start(): TitleSession {
    session ??= options.live({
      onMessage,
      onState: (state) => {
        notices.live = state === 'reconnecting';
        show({});
      },
    });
    return session;
  }

  /** The control's one button: ask for a title for what was typed. */
  function press(typed: string) {
    const text = typed.trim();
    if (shown.state === 'thinking' || !text) return;
    pieces = '';
    notices.ai = false;
    show({ state: 'thinking', title: undefined });
    start().send(titleAsk, { text });
  }

  return {
    shown: () => shown,
    press,
    dispose: () => session?.close(),
  };
}

export type SuggestTitle = ReturnType<typeof createSuggestTitle>;
