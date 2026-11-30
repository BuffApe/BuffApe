import type { Fixture } from '@buffcore/modules/ai';
import { itemKeys } from '@buffcore/modules/generation';
import { founderFixture } from './modules/intake/fixture.ts';
import notesEs from './modules/notes/locales/es.json' with { type: 'json' };
import { TIP_MAX } from './modules/notes/tips.ts';

/**
 * The playground's recorded AI answers (`APE_AI_MODE=fixture`, tests, the gate): everything works
 * with no keys. A fixture answers the first call whose input fits its `when`.
 */

/** `notes.title`: on this note the cheapest candidate fails before any output, and the next answers. */
export const HAND_OVER = 'Plan the train trip to the coast for the long weekend.';

/** The tips a run writes: one passes, one is too long (regenerated), one QA keeps failing (flagged). */
export const TIPS = {
  search: 'Search for any word you remember to find your notes again.',
  long: 'Pin the notes you open every day, so that they always stay right at the top of your list, above everything you have written since.',
  short: 'Pin the notes you open every day to keep them at the top.',
  wrong: 'Notes sync to every device even while you are offline.',
  /** What AI QA says about `wrong`, each try. */
  sync: 'It says notes sync while offline; they sync once the device is back online.',
  /** The reviewer's note when they send `wrong` back. */
  note: 'Say that notes sync once the device is back online.',
  fixed: 'Notes sync to your other devices once you are back online.',
};

/** The Spanish set: `search` first misses the glossary's term, and is translated again. */
export const TIPS_ES = {
  search: 'Busca cualquier palabra que recuerdes para volver a encontrar tus apuntes.',
  searchFixed: 'Busca cualquier palabra que recuerdes para volver a encontrar tus notas.',
  pin: 'Fija las notas que abres cada día para tenerlas siempre arriba.',
  offline: 'Las notas se sincronizan con tus otros dispositivos cuando vuelves a tener conexión.',
};

/**
 * `ape i18n translate es` on the notes module's strings (the v0.6 gate empties its Spanish
 * catalog): the catalog's own Spanish, by item key.
 */
export const CATALOG_ES: Record<string, string> = Object.fromEntries(
  [...itemKeys(Object.keys(notesEs)).keys].map(([item, key]) => [
    item,
    notesEs[key as keyof typeof notesEs],
  ]),
);

/** What an app asking the AI gateway gets back: a tool call when it offers tools, else this. */
export const GATEWAY = {
  text: 'Hello from the playground’s gateway.',
  toolCall: { tool: 'get_weather', input: { city: 'Lisbon' } },
};

/** A reply drafted from the support playbook, in the reporter's language, citing its first rule. */
export const REPLY = {
  rule: {
    playbook: 'Support',
    text: "Reply in the member's language, in two to four short sentences. Thank them once, say what you understood, and say what happens next.",
  },
  en: "Hi,\n\nThank you for letting us know. We understand a note didn't look right; the team will check it and write back.\n\nThe team",
  es: 'Hola:\n\nGracias por avisarnos. Entendemos que una nota no se veía bien; el equipo la revisará y te escribirá.\n\nEl equipo',
};

/** The weekly summary's page, by language. */
export const WEEK_PAGE = {
  en: [
    'A steady week: people kept writing notes, and every report got a reply.',
    'Nothing waits for you in the inbox, and the backups all worked.',
  ],
  es: [
    'Una semana tranquila: la gente siguió escribiendo notas y cada informe tuvo respuesta.',
    'Nada te espera en la bandeja y todas las copias de seguridad funcionaron.',
  ],
};

const tooLong = (text: string) => `${text.length} characters; a tip has at most ${TIP_MAX}`;
const GLOSSARY = 'glossary: Use the glossary: “notes” as “notas”.';

const tip = (key: string, text: string) => ({ key, content: { text } });
/** A regeneration (or translating again): for this item, its content and why, the next content. */
const redo = (key: string, text: string, reasons: string[], next: string): Fixture => ({
  when: { redo: { key, content: { text }, reasons } },
  output: { items: [tip(key, next)] },
  usage: { inputTokens: 1100, outputTokens: 50 },
});
const PASS = { passed: true, reasons: [] };
const QA_USAGE = { inputTokens: 1200, outputTokens: 60 };

export const fixtures: Record<string, readonly Fixture[]> = {
  'assistant.ask': [
    founderFixture,
    {
      when: { question: 'Remove the sample note' },
      output: {
        text: 'Check this plan before approving the removal.',
        plan: {
          title: 'Remove the sample note',
          steps: [
            {
              actionKey: 'notes.remove_note',
              input: { params: { noteId: '01928c6e-0000-7000-8000-000000000091' } },
              summary: 'Remove the sample note from its account.',
              when: { kind: 'now' },
            },
          ],
        },
      },
      usage: { inputTokens: 100, outputTokens: 60 },
    },
    {
      toolCalls: [{ tool: 'connect_describe_product', input: {} }],
      output: {
        text: 'I read the installed packages and their available channels. I can look things up and draft a plan; no action has run.',
        plan: null,
      },
      usage: { inputTokens: 100, outputTokens: 40 },
    },
  ],
  // Streamed ("Suggest a title"), the model first looks at the member's recent titles; a one-shot
  // call (saving a note) has no tools and answers at once.
  'notes.title': [
    { when: { body: HAND_OVER }, model: 'claude-haiku-5-5', fails: 'error', output: null },
    {
      toolCalls: [{ tool: 'recent_titles', input: {} }],
      output: 'A first note',
      usage: { inputTokens: 42, outputTokens: 4 },
    },
  ],
  'content.generate.tip': [
    redo('pin', TIPS.long, [`length: ${tooLong(TIPS.long)}`], TIPS.short),
    redo('offline', TIPS.wrong, [TIPS.sync], TIPS.wrong),
    redo('offline', TIPS.wrong, [TIPS.note], TIPS.fixed),
    // A run's first call, whatever its topic.
    {
      output: {
        items: [tip('search', TIPS.search), tip('pin', TIPS.long), tip('offline', TIPS.wrong)],
      },
      usage: { inputTokens: 900, outputTokens: 240 },
    },
  ],
  // AI QA, per item: it reads what is live first on `search`; it fails `offline` until it's fixed.
  'content.qa': [
    {
      when: { key: 'offline', locale: 'en', content: { text: TIPS.fixed } },
      output: PASS,
      usage: QA_USAGE,
    },
    {
      when: { key: 'offline', locale: 'en' },
      output: { passed: false, reasons: [TIPS.sync] },
      usage: QA_USAGE,
    },
    {
      when: { key: 'search', locale: 'en' },
      toolCalls: [{ tool: 'read_live', input: { key: 'search' } }],
      output: PASS,
      usage: QA_USAGE,
    },
    { output: PASS, usage: QA_USAGE },
  ],
  // A report's reply and the weekly summary, each in the language it is written for.
  'support.draft_reply': [
    { when: { language: 'es' }, output: { reply: REPLY.es, rule: REPLY.rule } },
    {
      output: { reply: REPLY.en, rule: REPLY.rule },
      usage: { inputTokens: 500, outputTokens: 60 },
    },
  ],
  'automation.draft_conversation': [
    {
      when: { conversationText: [{ from: 'contact', text: 'Una nota desapareció al guardarla.' }] },
      output: { reply: REPLY.es, rule: REPLY.rule },
    },
    {
      output: { reply: REPLY.en, rule: REPLY.rule },
      usage: { inputTokens: 500, outputTokens: 60 },
    },
  ],
  'ops.weekly_summary': [
    { when: { language: 'es' }, output: { paragraphs: WEEK_PAGE.es } },
    { output: { paragraphs: WEEK_PAGE.en }, usage: { inputTokens: 400, outputTokens: 90 } },
  ],
  // The AI gateway (`ai-gateway`): with tools offered the model calls one; without, it writes.
  'ai.gateway': [
    {
      output: GATEWAY.text,
      toolCalls: [GATEWAY.toolCall],
      usage: { inputTokens: 14, outputTokens: 8 },
    },
  ],
  'i18n.translate': [
    redo('search', TIPS_ES.search, [GLOSSARY], TIPS_ES.searchFixed),
    // The app's strings (the `catalog` kind), each item `{ text }`.
    {
      when: { kind: 'catalog', to: 'es' },
      output: {
        items: Object.entries(CATALOG_ES).map(([key, text]) => ({ key, content: { text } })),
      },
      usage: { inputTokens: 400, outputTokens: 150 },
    },
    // A translation run's first call: the published tip set in Spanish.
    {
      output: {
        items: [
          tip('search', TIPS_ES.search),
          tip('pin', TIPS_ES.pin),
          tip('offline', TIPS_ES.offline),
        ],
      },
      usage: { inputTokens: 700, outputTokens: 200 },
    },
  ],
};
