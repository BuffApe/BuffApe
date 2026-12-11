// The fresh turns' routes: read a step's review or the critique, Take or Leave a finding or several,
// look again on demand, and the review's setting (Settings › Agents), kept in plan/agents.md with
// the other agent settings.
import {
  type AgentsFile,
  type Chat,
  freshAnswerBody,
  freshAnswersBody,
  freshReplySchema,
  freshStepSchema,
  reviewSettingBody,
} from '@buffcore/contracts/workbench';
import { readAgentsFile, writeAgentsFile } from '../../agents-file.ts';
import { lockKey, queueAgentsWrite } from '../agents-route.ts';
import { factsChanged } from '../merge-events.ts';
import type { UiAnswer, UiRoute } from '../routes.ts';
import { withStudioSave } from '../save-route.ts';
import type { FreshLooks } from './fresh.ts';
import { latest } from './fresh-auto.ts';
import { freshText, reviewedChat, stepChoice } from './fresh-prompts.ts';
import { personForTurn } from './person.ts';
import { t } from './prompt.ts';
import { holds } from './turn-owner.ts';

const invalid: UiAnswer = { status: 400, body: { error: t('chat.invalid') } };
/** A finding the step's review no longer holds: a newer review replaced the list the page showed. */
const replaced = (): UiAnswer => ({ status: 404, body: { error: freshText('fresh.replaced') } });
const refused = (key: string): UiAnswer => ({ status: 409, body: { error: freshText(key) } });
/** The studio's chats, as the again route reads them: each, and the turns this studio runs. */
type StepChats = { all(): Chat[]; active: ReadonlyMap<string, { chat: { id: string } }> };

async function saveSetting(root: string, on: boolean): Promise<void> {
  const before: AgentsFile = (await readAgentsFile(root)) ?? {
    default: 'claude',
    work: {},
    level: 'guide',
  };
  const { review: _old, ...rest } = before;
  if ((before.review !== false) === on) return;
  await writeAgentsFile(root, on ? rest : { ...rest, review: false });
  factsChanged('levels', 'unsaved');
}

/** Without the studio's chats (an older caller), there is no Look again: it must see their turns. */
export function freshRoutes(fresh: FreshLooks, root: string, chats?: StepChats): UiRoute[] {
  return [
    {
      method: 'GET',
      path: '/api/fresh/:step',
      right: 'read:chats',
      handle: ({ params }) => {
        const step = freshStepSchema.safeParse(params.step);
        if (!step.success) return invalid;
        return { status: 200, body: freshReplySchema.parse(fresh.read(step.data)) };
      },
    },
    {
      method: 'POST',
      path: '/api/fresh/:step/answer',
      right: 'build',
      origin: true,
      handle: async ({ params, body }) => {
        const step = freshStepSchema.safeParse(params.step);
        const answer = freshAnswerBody.safeParse(await body().catch(() => undefined));
        if (!step.success || step.data === 'prototype' || !answer.success) return invalid;
        const { id, answer: choice } = answer.data;
        if (fresh.autoTook(step.data, id)) return refused('fresh.autoTaken');
        return fresh.answer(step.data, id, choice)
          ? { status: 200, body: { ok: true } }
          : replaced();
      },
    },
    {
      method: 'POST',
      path: '/api/agents/review',
      right: 'settings',
      origin: true,
      handle: async ({ body }) => {
        const setting = reviewSettingBody.safeParse(await body().catch(() => undefined));
        if (!setting.success) return invalid;
        // In the queue, then read and written inside the save lock: never under a level save's
        // commit, and a busy refusal changes nothing; agent changes still wait for each other.
        const saved = await queueAgentsWrite(root, () =>
          withStudioSave(lockKey(root), async () => {
            await saveSetting(root, setting.data.on);
            return { ok: true as const };
          }),
        );
        return saved.ok
          ? { status: 202, body: saved }
          : { status: 409, body: { ok: false, error: saved.detail } };
      },
    },
    answersRoute(fresh),
    ...(chats ? [againRoute(fresh, chats)] : []),
  ];
}

/** Fix or Not now for several findings in one request: all of them, or none when one is unknown. */
function answersRoute(fresh: FreshLooks): UiRoute {
  return {
    method: 'POST',
    path: '/api/fresh/:step/answers',
    right: 'build',
    origin: true,
    handle: async ({ params, body }) => {
      const step = freshStepSchema.safeParse(params.step);
      const answers = freshAnswersBody.safeParse(await body().catch(() => undefined));
      if (!step.success || step.data === 'prototype' || !answers.success) return invalid;
      const { ids, answer } = answers.data;
      // Autopilot already sent them: a person's press must not start a second fix turn.
      if (fresh.autoTook(step.data, ids)) return refused('fresh.autoTaken');
      return fresh.answer(step.data, ids, answer)
        ? { status: 200, body: { ok: true } }
        : replaced();
    },
  };
}

/**
 * Look again: a new review of the step on demand, the path a finished turn takes (queued behind a
 * review that is running). Refused while the step's chat runs, when its latest chat is not one a
 * finished turn would have reviewed (another agent's, say), when the review is off, or closing.
 */
function againRoute(fresh: FreshLooks, chats: StepChats): UiRoute {
  return {
    method: 'POST',
    path: '/api/fresh/:step/again',
    right: 'build',
    origin: true,
    handle: (request) => {
      const step = freshStepSchema.safeParse(request.params.step);
      if (!step.success || step.data === 'prototype') return invalid;
      const own = chats.all().filter((chat) => chat.page === step.data && !chat.change);
      if (own.some((chat) => chat.state === 'running' || holds(chats, chat.id)))
        return refused('fresh.againRunning');
      // The step's latest chat: its model and effort are the review's.
      const last = latest(own);
      if (!last || !reviewedChat(last, step.data)) return refused('fresh.againAgent');
      // On Autopilot its findings are sent for the person who asked.
      const person = personForTurn(request);
      const started = fresh.lookAgain(step.data, stepChoice(last), { person });
      if (started === 'off') return refused('fresh.againOff');
      if (started === 'closing') return refused('fresh.againClosing');
      return { status: 202, body: { ok: true } };
    },
  };
}
