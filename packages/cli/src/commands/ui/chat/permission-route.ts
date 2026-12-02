import {
  chatIdSchema,
  permissionAnswerBody,
  permissionAnswerReply,
} from '@buffcore/contracts/workbench';
import type { UiAnswer, UiRoute } from '../routes.ts';
import { t } from './prompt.ts';
import { keepStepRules } from './step-rules.ts';
import { lineText } from './stream-text.ts';
import type { ChatEngine } from './turn.ts';

const refused = (status: number, text: string): UiAnswer => ({ status, body: { error: text } });

/**
 * A person's answer to a paused turn's card: Allow once, Always allow in this step, or Don't
 * allow. Only the studio page reaches it (its token or the host's sign-in, Origin, the settings
 * right), and only for the card the running launch shows now: an answer naming another card, an
 * ended launch or another chat is refused. "Always" keeps the card's own rules, never words from
 * the request, before the turn goes on.
 */
export function permissionRoute(engine: ChatEngine): UiRoute {
  return {
    method: 'POST',
    path: '/api/chats/:id/permission',
    right: 'settings',
    origin: true,
    handle: async (request) => {
      const id = request.params.id as string;
      if (!chatIdSchema.safeParse(id).success) return refused(400, t('chat.invalid'));
      const body = permissionAnswerBody.safeParse(await request.body().catch(() => undefined));
      if (!body.success) return refused(400, t('chat.invalid'));
      const run = [...engine.active.values()].find((active) => active.chat.id === id);
      const pending = run?.asks?.asking;
      if (!pending || pending.id !== body.data.id) return refused(409, lineText('chat.ask.none'));
      if (body.data.answer === 'always') {
        if (!pending.rules.length) return refused(409, lineText('chat.ask.onceOnly'));
        try {
          await keepStepRules(engine.root, run.chat.work, pending.rules);
        } catch {
          return refused(409, lineText('chat.allow.settings'));
        }
        // The card may have ended while the file was written; the rule is kept either way.
        if (run.asks?.asking !== pending) return refused(409, lineText('chat.ask.none'));
      }
      pending.answer(body.data.answer);
      return { status: 200, body: permissionAnswerReply.parse({ ok: true }) };
    },
  };
}
