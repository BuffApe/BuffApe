import { defineRealtime } from '@buffcore/modules/realtime';
import { TITLES_PATH, titleAsk } from './modules/notes/contract.ts';
import { suggestTitle } from './modules/notes/titles.ts';

/**
 * The playground's live sessions, used once `realtime` is turned on: "Suggest a title" on Notes.
 * The member's note arrives as `title.ask` and the title streams back. One title at a time, so the
 * handler awaits it (a failure is reported like any handler's).
 */
export const realtime = defineRealtime({
  path: TITLES_PATH,
  messages: [titleAsk],
  ticketSeconds: 60,
  onMessage: (ctx, session, message) => suggestTitle(ctx, session, message),
});
