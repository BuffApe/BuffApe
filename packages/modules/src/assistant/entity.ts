import type { AssistantAnswer, AssistantPlan } from '@buffcore/contracts/automation';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

export type AskOutcome = AssistantAnswer | { failure: 'asker_gone' | 'ai_unavailable' };
export const AssistantAskEntity = defineEntity({
  name: 'AssistantAskEntity',
  tableName: 'assistant_asks',
  properties: {
    id: primaryId(),
    operatorId: p.uuid().index(),
    askText: p.text().fieldName('question'),
    state: p.enum(['asking', 'answered', 'failed'] as const).default('asking'),
    askAnswer: p.json<AskOutcome>().nullable().fieldName('answer'),
    callId: p.uuid().nullable(),
    createdAt: p
      .datetime()
      .onCreate(() => new Date())
      .index(),
    answeredAt: p.datetime().nullable(),
    askPlan: p.json<AssistantPlan>().nullable().fieldName('plan'),
  },
});
// Free text and read results may include personal data. Never log these payloads.
markSensitive('AssistantAskEntity', {
  askText: 'content',
  askAnswer: 'content',
  askPlan: 'content',
});
