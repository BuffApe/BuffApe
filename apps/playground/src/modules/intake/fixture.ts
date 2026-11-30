import type { Fixture } from '@buffcore/modules/ai';
import { exampleBody, exampleI18n, RESPONDENTS } from './example.ts';

const t = exampleI18n.forLocale('en');
export const founderFixture: Fixture = {
  when: { question: t('intake.example.question') },
  toolSteps: [
    [
      { tool: 'intake_list_answers', input: { query: { frequency: 'weekly', limit: 100 } } },
      { tool: 'connect_describe_product', input: {} },
    ],
    RESPONDENTS.filter((r) => r.frequency === 'weekly').map((r) => ({
      tool: 'connect_list_reachable',
      input: { params: { accountId: r.accountId, userId: r.userId } },
    })),
  ],
  output: {
    text: t('intake.example.answer'),
    plan: {
      title: t('intake.example.title'),
      steps: [
        {
          actionKey: 'intake.email_members',
          input: { body: exampleBody() },
          summary: t('intake.example.summary'),
          when: { kind: 'now' },
        },
      ],
    },
  },
  usage: { inputTokens: 500, outputTokens: 180 },
};
