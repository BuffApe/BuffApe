import type { AiConfig, ProfileSpec } from '@buffcore/modules/ai';
import { fixtures } from './fixtures.ts';

const haiku = { provider: 'anthropic', model: 'claude-haiku-5-5' } as const;
const gptMini = { provider: 'openai', model: 'gpt-5-mini-2025-08-07' } as const;
const flashLite = { provider: 'google-vertex', model: 'gemini-3.5-flash-lite' } as const;

/** Content work on the worker: one model, room to write a set and to think it over. */
const contentProfile = (maxSteps?: number): ProfileSpec => ({
  runtime: 'direct',
  candidates: [haiku],
  instructions: 'v1',
  limits: { maxOutputTokens: 2000, timeoutMs: 60_000, ...(maxSteps ? { maxSteps } : {}) },
});

/**
 * The playground's AI policy. `authoring` (titles, tips, the weekly summary) is cleared for all
 * three providers; `review` (AI QA and translation, which judge and rewrite content) only for
 * Anthropic and Google. `support` drafts replies to reports, so it receives what members write
 * (`content`). `gateway` is what the AI gateway's keys get: whatever a key holder sends, so only
 * Anthropic and OpenAI. Products with children's data define stricter classes (a tutoring app keeps a
 * child's words from every model).
 */
export const ai: AiConfig = {
  classes: {
    assistant: {
      providers: ['anthropic'],
      personal: true,
      receives: ['content', 'contact'],
      description:
        'Reads operator-reachable content and contact details for the synthetic intake campaign example.',
    },
    authoring: {
      providers: ['anthropic', 'openai', 'google-vertex'],
      description: 'No personal data, ever.',
    },
    review: {
      providers: ['anthropic', 'google-vertex'],
      description: 'Checks and translates content; no personal data.',
    },
    support: {
      providers: ['anthropic'],
      description: 'Reads what a member reported, to draft the reply a person edits and sends.',
      personal: true,
      receives: ['content'],
    },
    gateway: {
      providers: ['anthropic', 'openai'],
      description: 'Whatever an app sends with a gateway key: no personal data, by agreement.',
    },
  },
  profiles: {
    'assistant.ask': contentProfile(10),
    // The cheapest of three, by catalog price and the purpose's mean tokens: Claude Haiku 5.5 now.
    // One that fails before any output hands over to the next.
    'notes.title': {
      runtime: 'direct',
      candidates: [flashLite, gptMini, haiku],
      choose: 'cheapest',
      instructions: 'v1',
      limits: { maxOutputTokens: 30, timeoutMs: 5000, dailyCapMicroUsd: 2_000_000 },
    },
    'content.generate.tip': contentProfile(),
    'content.qa': contentProfile(4),
    'i18n.translate': contentProfile(),
    // BuffCore's automation purposes (their classes: `src/automation.ts`).
    'support.draft_reply': {
      runtime: 'direct',
      candidates: [haiku],
      instructions: 'v1',
      limits: { maxOutputTokens: 600, timeoutMs: 20_000 },
    },
    'automation.draft_conversation': {
      runtime: 'direct',
      candidates: [haiku],
      instructions: 'v1',
      limits: { maxOutputTokens: 600, timeoutMs: 20_000 },
    },
    'ops.weekly_summary': {
      runtime: 'direct',
      candidates: [haiku],
      instructions: 'v1',
      limits: { maxOutputTokens: 800, timeoutMs: 30_000 },
    },
  },
  // No `prices`: a call costs what BuffCore's model catalog says.
  fixtures,
  // A replay comparison runs these when `notes.title` has no logged calls yet.
  testSets: {
    'assistant.ask': { en: [{ input: { question: 'What is installed?', actions: [] } }] },
    'automation.draft_conversation': {
      en: [
        {
          input: {
            conversationText: [{ from: 'contact', text: 'A note disappeared after saving.' }],
            playbook: null,
          },
        },
      ],
      es: [
        {
          input: {
            conversationText: [{ from: 'contact', text: 'Una nota desapareció al guardarla.' }],
            playbook: null,
          },
        },
      ],
    },
    'notes.title': {
      en: [
        {
          input: { body: 'Water the basil and the mint on Sunday morning.' },
          tools: [{ tool: 'recent_titles', input: {}, output: ['Groceries'] }],
        },
        { input: { body: 'Call the dentist about moving the appointment.' } },
      ],
      es: [{ input: { body: 'Regar la albahaca y la menta el domingo por la mañana.' } }],
    },
  },
  payloadDays: 30,
};
