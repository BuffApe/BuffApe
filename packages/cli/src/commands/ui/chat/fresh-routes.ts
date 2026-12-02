// The fresh turns' routes: read a step's review or the critique, Take or Leave a finding, and the
// review's setting (Settings › Agents), kept in plan/agents.md with the other agent settings.
import {
  type AgentsFile,
  freshAnswerBody,
  freshReplySchema,
  freshStepSchema,
  reviewSettingBody,
} from '@buffcore/contracts/workbench';
import { readAgentsFile, writeAgentsFile } from '../../agents-file.ts';
import { queueAgentsWrite } from '../agents-route.ts';
import { factsChanged } from '../merge-events.ts';
import type { UiAnswer, UiRoute } from '../routes.ts';
import type { FreshLooks } from './fresh.ts';
import { t } from './prompt.ts';

const invalid: UiAnswer = { status: 400, body: { error: t('chat.invalid') } };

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

export function freshRoutes(fresh: FreshLooks, root: string): UiRoute[] {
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
        return fresh.answer(step.data, id, choice)
          ? { status: 200, body: { ok: true } }
          : { status: 404, body: { error: t('chat.missing') } };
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
        await queueAgentsWrite(root, () => saveSetting(root, setting.data.on));
        return { status: 202, body: { ok: true } };
      },
    },
  ];
}
