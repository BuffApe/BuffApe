/**
 * Synthetic AI profiles for the AI › Profiles scenes. Made up. Four purposes: the playground's
 * `notes.title`, a made-up `notes.ask` (its class carries personal data, so OpenAI isn't cleared
 * for it and its replays use the test set), and generation's `content.generate.tip` and
 * `content.qa`. `notes.title` has a draft that picks the cheapest of three models; `notes.ask` has
 * a draft that picks the fastest of two. Their comparisons are in `ai-replays.ts`.
 */

export const OWNER = 'Olivia Owner';
const MARCO = 'Marco Diaz';

export const haiku = { provider: 'anthropic', model: 'claude-haiku-5-5' };
const sonnet = { provider: 'anthropic', model: 'claude-sonnet-5' };
export const flash = { provider: 'google-vertex', model: 'gemini-2.5-flash' };
const pro = { provider: 'google-vertex', model: 'gemini-2.5-pro' };
const mini = { provider: 'openai', model: 'gpt-5-mini' };
const gpt = { provider: 'openai', model: 'gpt-5' };

export const authoring = {
  key: 'authoring',
  providers: ['anthropic', 'google-vertex', 'openai'],
  personal: false,
};
export const personal = {
  key: 'personal',
  providers: ['anthropic', 'google-vertex'],
  personal: true,
};

const titleLimits = { maxOutputTokens: 40, timeoutMs: 4000, dailyCapMicroUsd: 2_000_000 };

/** `notes.title`, newest first: the draft, the published version 3, and two earlier ones. */
export const titleDraftVersion = {
  version: 4,
  state: 'draft' as const,
  candidates: [haiku, flash, mini],
  choose: 'cheapest' as const,
  instructions: 'v2',
  limits: titleLimits,
  at: '2026-10-12T09:14:00.000Z',
  by: OWNER,
};
export const titleV3 = {
  version: 3,
  state: 'published' as const,
  candidates: [haiku, flash],
  choose: 'listed' as const,
  instructions: 'v2',
  limits: titleLimits,
  at: '2026-10-08T16:20:00.000Z',
  by: OWNER,
};
const titleV2 = {
  version: 2,
  state: 'previous' as const,
  candidates: [haiku, flash],
  choose: 'listed' as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 60, timeoutMs: 5000 },
  at: '2026-10-01T11:02:00.000Z',
  by: MARCO,
};
const titleV1 = {
  version: 1,
  state: 'previous' as const,
  candidates: [haiku],
  choose: 'listed' as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 60, timeoutMs: 5000 },
  at: '2026-09-20T08:00:00.000Z',
  by: null,
};
export const titleHistory = [titleDraftVersion, titleV3, titleV2, titleV1];

/** After version 4 is published: the history the roll back asks over. */
export const titleAfterPublish = [
  { ...titleDraftVersion, state: 'published' as const, at: '2026-10-12T10:05:00.000Z' },
  { ...titleV3, state: 'previous' as const },
  titleV2,
  titleV1,
];

const askLimits = {
  maxOutputTokens: 400,
  timeoutMs: 8000,
  firstTokenMs: 1500,
  maxSteps: 4,
  dailyCapMicroUsd: 500_000,
};
export const askV2 = {
  version: 2,
  state: 'published' as const,
  candidates: [haiku, flash],
  choose: 'listed' as const,
  instructions: 'v3',
  limits: askLimits,
  at: '2026-10-05T13:45:00.000Z',
  by: OWNER,
};

export const purposes = [
  {
    purpose: 'content.generate.tip',
    class: 'authoring',
    personal: false,
    kind: 'agent' as const,
    hasDraft: false,
    published: {
      version: 1,
      state: 'published' as const,
      candidates: [pro],
      choose: 'listed' as const,
      instructions: 'v1',
      limits: { maxOutputTokens: 4000, timeoutMs: 60_000, maxSteps: 8 },
      at: '2026-10-10T07:30:00.000Z',
      by: null,
    },
  },
  {
    purpose: 'content.qa',
    class: 'authoring',
    personal: false,
    kind: 'agent' as const,
    hasDraft: false,
    published: {
      version: 1,
      state: 'published' as const,
      candidates: [sonnet],
      choose: 'listed' as const,
      instructions: 'v1',
      limits: { maxOutputTokens: 2000, timeoutMs: 45_000, maxSteps: 6 },
      at: '2026-10-10T07:30:00.000Z',
      by: null,
    },
  },
  {
    purpose: 'notes.ask',
    class: 'personal',
    personal: true,
    kind: 'stream' as const,
    hasDraft: true,
    published: askV2,
  },
  {
    purpose: 'notes.title',
    class: 'authoring',
    personal: false,
    kind: 'call' as const,
    hasDraft: true,
    published: titleV3,
  },
];

/** The model catalog for a purpose of the `authoring` class: every provider is cleared. */
const models = [
  { ...haiku, inputUsdPerM: 1, outputUsdPerM: 5, p50Ms: 540, perCallMicroUsd: 62 },
  { ...flash, inputUsdPerM: 0.3, outputUsdPerM: 2.5, p50Ms: 610, perCallMicroUsd: 24 },
  { ...mini, inputUsdPerM: 0.25, outputUsdPerM: 2, p50Ms: null, perCallMicroUsd: 19 },
  { ...sonnet, inputUsdPerM: 3, outputUsdPerM: 15, p50Ms: 1180, perCallMicroUsd: 186 },
  { ...pro, inputUsdPerM: 1.25, outputUsdPerM: 10, p50Ms: 1420, perCallMicroUsd: 101 },
  { ...gpt, inputUsdPerM: 1.25, outputUsdPerM: 10, p50Ms: null, perCallMicroUsd: 98 },
];
export const titleCatalog = models;

/** For `notes.ask` (class `personal`): OpenAI isn't cleared, so its models can't be added. */
export const askCatalog = models.map((m) => ({
  ...m,
  p50Ms: m.p50Ms === null ? null : m.p50Ms * 3,
  perCallMicroUsd: m.perCallMicroUsd === null ? null : m.perCallMicroUsd * 24,
  ...(m.provider === 'openai' ? { problem: 'not_cleared' as const } : {}),
}));

export const instructionVersions = ['v1', 'v2'];
export const askInstructionVersions = ['v1', 'v2', 'v3'];

/** `notes.title`'s draft, before its comparison (`ai-replays.ts` has it after). */
export const titleDraft = {
  purpose: 'notes.title',
  class: authoring,
  kind: 'call' as const,
  published: titleV3,
  draft: titleDraftVersion,
  changes: ['candidates', 'choose'] as const,
  replay: null,
};

/** `notes.ask`'s draft: the fastest of two, a longer first-token wait; not compared yet. */
export const askDraft = {
  purpose: 'notes.ask',
  class: personal,
  kind: 'stream' as const,
  published: askV2,
  draft: {
    ...askV2,
    version: 3,
    state: 'draft' as const,
    candidates: [flash, haiku],
    choose: 'fastest' as const,
    limits: { ...askLimits, firstTokenMs: 2000 },
    at: '2026-10-12T11:20:00.000Z',
  },
  changes: ['candidates', 'choose', 'limits'] as const,
  replay: null,
};
