/**
 * Synthetic replay comparisons for the AI › Profiles scenes. Made up. `notes.title`'s draft against
 * version 3 on its last 20 logged notes; `notes.ask`'s draft against version 2 on its English test
 * set (its class carries personal data), still running.
 */
import {
  askV2,
  flash,
  haiku,
  OWNER,
  titleDraft,
  titleDraftVersion,
  titleV3,
} from './ai-profiles.ts';

/** Twenty logged notes, each with the title version 3 gave it and the one the draft gives. */
const notes: [body: string, v3: string, draft: string][] = [
  [
    'Rice, black beans, plantains, limes and a bag of oranges.',
    'Groceries',
    'Groceries for the week',
  ],
  [
    'Ask to move Thursday’s check-up to the morning.',
    'Dentist check-up',
    'Move the dentist check-up',
  ],
  [
    'Finish chapters 4 to 6 before we meet on the 20th.',
    'Book club reading',
    'Book club: chapters 4 to 6',
  ],
  [
    'Pack the tent, two sleeping bags and the camping stove for Saturday.',
    'Camping gear',
    'Camping on Saturday',
  ],
  [
    'Water the tomatoes every other day while Ana is away.',
    'Water the tomatoes',
    'Tomatoes while Ana is away',
  ],
  ['Pick up the bike from the repair shop after 5.', 'Bike repair', 'Pick up the bike'],
  ['Renew the library card online before it runs out.', 'Library card', 'Renew the library card'],
  [
    'Bring the blue folder to the meeting with the landlord.',
    'Landlord meeting',
    'Meeting with the landlord',
  ],
  [
    'Ideas for the garden: a bench, more lavender, a small pond.',
    'Garden ideas',
    'Ideas for the garden',
  ],
  [
    'Return the drill to Sam and thank him for the ladder too.',
    'Return the drill',
    'Return Sam’s drill',
  ],
  [
    'Practice the song for Friday, the second verse especially.',
    'Song practice',
    'Practice for Friday',
  ],
  [
    'Order more printer paper and two black ink cartridges.',
    'Printer supplies',
    'Printer paper and ink',
  ],
  [
    'Check the train times for the trip to the coast in November.',
    'Train times',
    'Trip to the coast',
  ],
  [
    'Write to Grandma about the photos from the wedding.',
    'Letter to Grandma',
    'Wedding photos for Grandma',
  ],
  [
    'Clean the gutters before the rain starts next week.',
    'Clean the gutters',
    'Gutters before the rain',
  ],
  ['Try the lentil soup recipe from the market stall.', 'Lentil soup', 'Lentil soup recipe'],
  [
    'Swap the winter tyres on the car in the first week of December.',
    'Winter tyres',
    'Winter tyres in December',
  ],
  [
    'Measure the window in the small room for new blinds.',
    'Measure the window',
    'Blinds for the small room',
  ],
  [
    'Collect the parcel from the post office, the slip is on the fridge.',
    'Parcel pickup',
    'Parcel at the post office',
  ],
  [
    'Plan the birthday picnic: cake, blanket, games and lemonade for eight.',
    'Birthday picnic',
    'A birthday picnic in the park with cake, games and lemonade for everyone',
  ],
];

/** The checks the playground runs on a title, and on an answer about the notes. */
const checks = (failed?: string) =>
  ['max_words', 'no_quotes'].map((check) => ({ check, passed: check !== failed }));
const askChecks = (failed?: string) =>
  ['cites_a_date', 'names_the_note'].map((check) => ({ check, passed: check !== failed }));

/** One side's answer to a case, as the replay view takes it. */
type Answer = {
  status: 'ok' | 'check_failed' | 'timeout';
  output: string | null;
  provider: string;
  model: string;
  checks: { check: string; passed: boolean }[];
  costMicroUsd: number;
  latencyMs: number;
  fromLog: boolean;
};

/** One side's answer to a case. */
const answer = (
  output: string,
  side: { provider: string; model: string },
  costMicroUsd: number,
  latencyMs: number,
  fromLog: boolean,
): Answer => ({
  status: 'ok' as const,
  output,
  ...side,
  checks: checks(),
  costMicroUsd,
  latencyMs,
  fromLog,
});

/**
 * Version 3's titles come from the log. It wrote one title too long (case 5); the draft wrote one
 * too long (case 20) and timed out once (case 13).
 */
const titleCases = notes.map(([body, v3, draft], i) => {
  const published = answer(v3, haiku, 58 + (i % 5) * 3, 500 + (i % 7) * 40, true);
  const drafted = answer(draft, flash, 21 + (i % 4) * 2, 560 + (i % 6) * 50, false);
  const id = `case-${i + 1}`;
  const input = { body };
  if (i === 4) {
    const long = { ...published, status: 'check_failed' as const, checks: checks('max_words') };
    return { id, input, published: long, draft: drafted };
  }
  if (i === 19) {
    const long = { ...drafted, status: 'check_failed' as const, checks: checks('max_words') };
    return { id, input, published, draft: long };
  }
  if (i === 12) {
    const late = {
      ...drafted,
      status: 'timeout' as const,
      output: null,
      checks: [],
      costMicroUsd: 0,
      latencyMs: 4000,
    };
    return { id, input, published, draft: late };
  }
  return { id, input, published, draft: drafted };
});

export const titleComparison = {
  purpose: 'notes.title',
  at: '2026-10-12T09:31:00.000Z',
  by: OWNER,
  source: { kind: 'logged' as const, count: 20 },
  status: 'done' as const,
  done: 20,
  published: {
    version: 3,
    candidates: titleV3.candidates,
    choose: 'listed' as const,
    passed: 19,
    failedChecks: 1,
    errors: 0,
    costMicroUsd: 1_340,
    p50Ms: 600,
    fromLog: 20,
  },
  draft: {
    version: 4,
    candidates: titleDraftVersion.candidates,
    choose: 'cheapest' as const,
    passed: 18,
    failedChecks: 1,
    errors: 1,
    costMicroUsd: 480,
    p50Ms: 680,
    fromLog: 0,
  },
  cases: titleCases,
};

/** `notes.title`'s draft after its comparison. */
export const titleDraftCompared = { ...titleDraft, replay: titleComparison };

/** The test set's questions, with the answer each version gives. */
const asks: [question: string, v2: string, draft: string][] = [
  [
    'When did I pick up the bike from the repair shop?',
    'You picked it up on 28 September, says “Pick up the bike”.',
    '28 September (“Pick up the bike”).',
  ],
  [
    'What do I need for the camping trip?',
    'The tent, two sleeping bags and the stove, from “Camping gear” (4 October).',
    'Tent, two sleeping bags, stove: “Camping gear”, 4 October.',
  ],
  [
    'Which chapters are we reading for book club?',
    'Chapters 4 to 6, before the 20th (“Book club reading”, 6 October).',
    'Chapters 4 to 6, before the 20th.',
  ],
  [
    'What did I want to plant in the garden?',
    'More lavender, from “Garden ideas” (2 October).',
    'Lavender (“Garden ideas”, 2 October).',
  ],
  [
    'When is the dentist check-up?',
    'Thursday; you wanted the morning (“Dentist check-up”, 8 October).',
    'Thursday morning, if it moves (“Dentist check-up”, 8 October).',
  ],
  ['What do I still have to return to Sam?', '', ''],
  ['What should I bring to the landlord meeting?', '', ''],
  ['What goes in the lentil soup?', '', ''],
];

/** `notes.ask`'s comparison on its English test set, five of eight cases done. */
export const askComparison = {
  purpose: 'notes.ask',
  at: '2026-10-12T11:26:00.000Z',
  by: OWNER,
  source: { kind: 'testSet' as const, locale: 'en', count: 8 },
  status: 'running' as const,
  done: 5,
  published: {
    version: 2,
    candidates: askV2.candidates,
    choose: 'listed' as const,
    passed: 5,
    failedChecks: 0,
    errors: 0,
    costMicroUsd: 7_400,
    p50Ms: 1_820,
    fromLog: 0,
  },
  draft: {
    version: 3,
    candidates: [flash, haiku],
    choose: 'fastest' as const,
    passed: 4,
    failedChecks: 1,
    errors: 0,
    costMicroUsd: 2_650,
    p50Ms: 1_240,
    fromLog: 0,
  },
  // Case 3's draft answer doesn't name its note.
  cases: asks.map(([question, v2, draft], i) => ({
    id: `ask-${i + 1}`,
    input: { question },
    published:
      i < 5 ? { ...answer(v2, haiku, 1_480, 1_820 - i * 30, false), checks: askChecks() } : null,
    draft:
      i < 5
        ? {
            ...answer(draft, flash, 530, 1_240 + i * 20, false),
            status: i === 2 ? ('check_failed' as const) : ('ok' as const),
            checks: askChecks(i === 2 ? 'names_the_note' : undefined),
          }
        : null,
  })),
};
