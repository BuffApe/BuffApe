import type { AiConfig, ProfileSpec } from '../../ai/index.ts';
import { DRAFT_CONVERSATION } from '../draft-conversation.ts';

export const RULE = { playbook: 'Support', text: "Reply in the contact's language." };
export const REPLY = 'Hola, gracias por avisarnos. El equipo lo revisará y te escribirá.';
export const WORDS = 'La nota de la tetera ciruela desapareció.';
export const conversationText = [{ from: 'contact', text: WORDS }];

const profile: ProfileSpec = {
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
  instructions: 'v1',
  limits: { maxOutputTokens: 600, timeoutMs: 5000 },
};

/** Synthetic replay cases, including a conversation the playbook leaves to a person. */
export const conversationAi: AiConfig = {
  classes: { support: { providers: ['anthropic'], receives: ['content'], personal: true } },
  profiles: { [DRAFT_CONVERSATION]: profile },
  fixtures: {
    [DRAFT_CONVERSATION]: [
      { when: { conversationText: [] }, output: { reply: null, rule: null } },
      {
        when: { conversationText: [{ from: 'contact', text: 'No rule.' }] },
        output: { reply: REPLY, rule: null },
      },
      { output: { reply: REPLY, rule: RULE }, usage: { inputTokens: 200, outputTokens: 40 } },
    ],
  },
  testSets: {
    [DRAFT_CONVERSATION]: {
      es: [{ input: { conversationText, playbook: `# Support\n- ${RULE.text}` } }],
      en: [{ input: { conversationText: [], playbook: null } }],
    },
  },
};
