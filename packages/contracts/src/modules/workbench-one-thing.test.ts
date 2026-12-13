import { expect, test } from 'vitest';
import {
  CONTEXT_LENGTH,
  chatSchema,
  chosenKeepBody,
  MAX_CHOICES,
  MAX_QUESTIONS,
  persistedChatSchema,
} from './workbench-chats.ts';
import { freshAnswersBody, freshReviewSchema, MAX_FINDINGS } from './workbench-fresh.ts';
import { studioStateSchema } from './workbench-studio.ts';

const chat = {
  id: 'brief',
  title: 'brief',
  work: 'loop',
  page: 'brief',
  agent: 'claude',
  state: 'idle',
  messages: [],
} as const;
const at = '2026-12-10T06:00:00.000Z';

test('a waiting turn carries up to seven questions, each with an optional context and recommended answer', () => {
  expect(MAX_QUESTIONS).toBe(7);
  const questions = [
    {
      question: 'Keep new shifts hidden until the week is published?',
      context: 'Volunteers see a half-made week otherwise.',
      recommend: 'Yes, keep them hidden',
    },
    { question: 'How far ahead can volunteers book?' },
  ];
  const parsed = chatSchema.parse({
    ...chat,
    waiting: { question: questions[0]?.question, questions, at, turn: 't1' },
  });
  expect(parsed.waiting?.questions).toEqual(questions);
  const four = Array.from({ length: MAX_QUESTIONS + 1 }, () => ({ question: 'Why?' }));
  expect(
    chatSchema.safeParse({
      ...chat,
      waiting: { question: 'Why?', questions: four, at, turn: 't1' },
    }).success,
  ).toBe(false);
  expect(
    chatSchema.safeParse({
      ...chat,
      waiting: {
        question: 'Why?',
        questions: [{ question: 'Why?', recommend: '' }],
        at,
        turn: 't1',
      },
    }).success,
  ).toBe(false);
  for (const context of ['', 'x'.repeat(301)])
    expect(
      chatSchema.safeParse({
        ...chat,
        waiting: { question: 'Why?', questions: [{ question: 'Why?', context }], at, turn: 't1' },
      }).success,
    ).toBe(false);
});

test('a turn lists at most seven choices it made for the person, and records when they are kept', () => {
  const chosen = {
    items: [
      {
        choice: 'English and Spanish from day one',
        context: 'Your first buyers are in Mexico. Change it and they can’t read your app.',
      },
      { choice: 'Email sign-in' },
    ],
    at,
    turn: 't1',
    kept: true,
  };
  expect(chatSchema.parse({ ...chat, chosen }).chosen).toEqual(chosen);
  // A choice's line on why it matters is bounded like a question's, and never empty.
  for (const context of ['', 'x'.repeat(CONTEXT_LENGTH + 1)])
    expect(
      chatSchema.safeParse({
        ...chat,
        chosen: { items: [{ choice: 'A', context }], at, turn: 't1' },
      }).success,
    ).toBe(false);
  const many = Array.from({ length: MAX_CHOICES + 1 }, (_, i) => ({ choice: `Choice ${i}` }));
  expect(chatSchema.safeParse({ ...chat, chosen: { items: many, at, turn: 't1' } }).success).toBe(
    false,
  );
  expect(chatSchema.safeParse({ ...chat, chosen: { items: [], at, turn: 't1' } }).success).toBe(
    false,
  );
});

test('a chat saved when a choice was its words alone still loads, as a choice with no context', () => {
  const old = {
    ...chat,
    chosen: { items: ['Email sign-in', { choice: 'Dark first' }], at, turn: 't1' },
  };
  expect(chatSchema.safeParse(old).success).toBe(false);
  expect(persistedChatSchema.parse(old).chosen?.items).toEqual([
    { choice: 'Email sign-in' },
    { choice: 'Dark first' },
  ]);
  expect(
    persistedChatSchema.safeParse({ ...chat, chosen: { items: [''], at, turn: 't1' } }).success,
  ).toBe(false);
});

test('Keep names the list the person saw by its turn, and nothing else', () => {
  expect(chosenKeepBody.parse({ turn: 't1' })).toEqual({ turn: 't1' });
  for (const body of [{}, { turn: '' }, { turn: 'x'.repeat(129) }, { turn: 't1', kept: true }])
    expect(chosenKeepBody.safeParse(body).success).toBe(false);
});

test('several findings are fixed or left at once, never none and never more than a review holds', () => {
  expect(freshAnswersBody.parse({ ids: ['a1', 'b2'], answer: 'take' })).toEqual({
    ids: ['a1', 'b2'],
    answer: 'take',
  });
  expect(freshAnswersBody.safeParse({ ids: [], answer: 'leave' }).success).toBe(false);
  const ids = Array.from({ length: MAX_FINDINGS + 1 }, (_, i) => `f${i}`);
  expect(freshAnswersBody.safeParse({ ids, answer: 'take' }).success).toBe(false);
  expect(freshAnswersBody.safeParse({ ids: ['a1'], answer: 'fix' }).success).toBe(false);
  expect(freshAnswersBody.safeParse({ ids: ['a1'], answer: 'take', extra: 1 }).success).toBe(false);
});

test('a review records when Autopilot sent its findings to the step, and nothing else there', () => {
  const review = { state: 'done', agent: 'claude', at: '2026-12-10T10:00:00.000Z', findings: [] };
  expect(freshReviewSchema.parse(review).auto).toBeUndefined();
  const auto = { at: '2026-12-10T10:01:00.000Z' };
  expect(freshReviewSchema.parse({ ...review, auto }).auto).toEqual(auto);
  expect(freshReviewSchema.safeParse({ ...review, auto: {} }).success).toBe(false);
  expect(freshReviewSchema.safeParse({ ...review, auto: { at: 'today' } }).success).toBe(false);
});

test("the studio's chat list says a chat's step and how many questions wait, within the limits", () => {
  const chat = { id: 'c1', title: 'Brief', state: 'idle', agent: 'claude' };
  const list = (extra: object) => studioStateSchema.shape.chats.safeParse([{ ...chat, ...extra }]);
  expect(list({}).success).toBe(true);
  expect(list({ page: 'brief', openQuestions: 2 }).success).toBe(true);
  expect(list({ openQuestions: 0 }).success).toBe(false);
  expect(list({ openQuestions: MAX_QUESTIONS + 1 }).success).toBe(false);
  expect(list({ page: 'x'.repeat(41) }).success).toBe(false);
});
