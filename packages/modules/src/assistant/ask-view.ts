import type { AssistantAsk } from '@buffcore/contracts/automation';
import type { AskRow } from './plan-record.ts';

export const askView = (row: AskRow): AssistantAsk => ({
  id: row.id,
  question: row.askText,
  state: row.state,
  answer: row.askAnswer && !('failure' in row.askAnswer) ? row.askAnswer : null,
  failure: row.askAnswer && 'failure' in row.askAnswer ? row.askAnswer.failure : null,
  callId: row.callId ?? null,
  createdAt: row.createdAt.toISOString(),
  answeredAt: row.answeredAt?.toISOString() ?? null,
  plan: row.askPlan ?? null,
});
