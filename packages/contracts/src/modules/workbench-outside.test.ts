import { expect, it } from 'vitest';
import {
  type OutsideChange,
  type OutsideTopic,
  outsideActAnswerSchema,
  outsideChangeSchema,
  outsideChangesReadSchema,
  outsideIssuesReadSchema,
  outsideMergeBodySchema,
  outsideMergeReplySchema,
  outsideReplySchema,
  outsideSourceSchema,
  outsideStateSchema,
  outsideTopicSchema,
  workbenchApi,
} from './workbench.ts';

const topic: OutsideTopic = {
  id: 'topic:Ab-1.2_3',
  title: 'Review notes',
  count: 1_000_000_000,
  state: 'new',
  link: '/notes?topic=1#detail',
  summary: 'A person left an update',
  options: [{ id: 'review', label: 'Review' }],
  recommended: 'review',
};
const change: OutsideChange = {
  id: 'change-1',
  title: 'Improve search',
  state: 'ready',
  checks: 'passed',
  link: 'https://example.test/change/1',
  summary: 'Review complete',
};

it('accepts plain host facts and omits optional fields', () => {
  expect(workbenchApi.outside).toBe('/api/outside');
  expect(outsideIssuesReadSchema.parse({ topics: [topic] })).toEqual({ topics: [topic] });
  expect(outsideChangesReadSchema.parse({ changes: [change] })).toEqual({ changes: [change] });
  expect(
    outsideTopicSchema.parse({ id: 'a', title: 'One', summary: '', state: 'ignored' }),
  ).toEqual({
    id: 'a',
    title: 'One',
    summary: '',
    state: 'ignored',
  });
  const outside = {
    issues: { source: 'Tracker', state: 'ok', topics: [topic] },
    changes: { source: 'Review', state: 'unknown' },
  };
  expect(outsideReplySchema.parse(outside)).toEqual(outside);
  expect(
    outsideReplySchema.parse({ issues: { source: 'Tracker', state: 'ok', topics: [] } }),
  ).toEqual({
    issues: { source: 'Tracker', state: 'ok', topics: [] },
  });
  const state = { issues: { source: 'Tracker' }, changes: { source: 'Review' }, answers: true };
  expect(outsideStateSchema.parse(state)).toEqual(state);
});

it.each([
  { id: '' },
  { id: '_topic' },
  { id: 'x'.repeat(65) },
  { id: 'a/b' },
  { id: 'a\n' },
  { title: '' },
  { title: 'x'.repeat(121) },
  { title: 'a\u0000b' },
  { count: -1 },
  { count: 1.5 },
  { count: 1_000_000_001 },
  { count: 'one' },
  { state: 'ready' },
  { summary: 'x'.repeat(281) },
  { summary: 'a\u202Eb' },
  {
    options: Array.from({ length: 5 }, (_, i) => ({ id: `o${i}`, label: 'Choice' })),
    recommended: 'o0',
  },
  { options: [{ id: 'review', label: '' }] },
  { options: [{ id: 'review', label: 'x'.repeat(61) }] },
  { options: [{ id: 'review', label: 'a\u2066b' }] },
  { options: [{ id: '/review', label: 'Review' }] },
  { options: [{ id: 'review', label: 'Review', extra: true }] },
  { options: [topic.options?.[0], topic.options?.[0]] },
  { recommended: 'other' },
  { options: undefined },
  { html: '<p>Extra</p>' },
])('refuses an invalid topic field %j', (fields) => {
  expect(outsideTopicSchema.safeParse({ ...topic, ...fields }).success).toBe(false);
});

it.each([
  { id: '..' },
  { title: '' },
  { title: 'x'.repeat(121) },
  { summary: 'x'.repeat(161) },
  { summary: 'a\u200Fb' },
  { summary: 'a\u007Fb' },
  { state: 'planned' },
  { checks: 'healthy' },
  { branch: 'main' },
])('refuses an invalid change field %j', (fields) => {
  expect(outsideChangeSchema.safeParse({ ...change, ...fields }).success).toBe(false);
});

it.each([
  'javascript:alert(1)',
  'data:text/plain,test',
  'http://example.test',
  'mailto:a@example.test',
  '//example.test',
  '/\\example.test',
  'relative/path',
  'https:relative',
  'https:///example.test',
  'https://person@example.test',
  'https://person:secret@example.test',
  'https://@example.test',
  'https://[',
  ' https://example.test',
  'https://example.test\\outside',
  '/a\u202Db',
  '/a\tb',
  `/${'x'.repeat(2048)}`,
])('refuses the same unsafe link for a topic or change %j', (link) => {
  expect(outsideTopicSchema.safeParse({ ...topic, link }).success).toBe(false);
  expect(outsideChangeSchema.safeParse({ ...change, link }).success).toBe(false);
});

it('enforces strict envelopes, source labels, unique ids and the item caps', () => {
  for (const source of ['', 'x'.repeat(41), 'a\u202Ab', 'a\nb']) {
    expect(outsideSourceSchema.safeParse(source).success).toBe(false);
  }
  expect(outsideSourceSchema.parse('x'.repeat(40))).toHaveLength(40);
  expect(outsideStateSchema.safeParse({ answers: false }).success).toBe(false);
  expect(outsideStateSchema.safeParse({ issues: { source: 'Tracker', topics: [] } }).success).toBe(
    false,
  );
  expect(outsideReplySchema.safeParse({ extra: true }).success).toBe(false);
  expect(
    outsideReplySchema.safeParse({ issues: { source: 'Tracker', state: 'unknown', topics: [] } })
      .success,
  ).toBe(false);
  expect(outsideChangesReadSchema.safeParse({ changes: [], token: 'extra' }).success).toBe(false);
  for (const [key, schema, item] of [
    ['topics', outsideIssuesReadSchema, topic],
    ['changes', outsideChangesReadSchema, change],
  ] as const) {
    const items = Array.from({ length: 50 }, (_, id) => ({ ...item, id: `item-${id}` }));
    expect(schema.safeParse({ [key]: items }).success).toBe(true);
    expect(schema.safeParse({ [key]: [...items, item] }).success).toBe(false);
    expect(schema.safeParse({ [key]: [item, item] }).success).toBe(false);
  }
});

it('caps each answer in UTF-8 bytes even with valid rows and a shorter character count', () => {
  const link = `/notes/${'漢'.repeat(2000)}`;
  const topics = Array.from({ length: 50 }, (_, id) => ({ ...topic, id: `topic-${id}`, link }));
  const changes = Array.from({ length: 50 }, (_, id) => ({ ...change, id: `change-${id}`, link }));
  expect(outsideTopicSchema.safeParse(topics[0]).success).toBe(true);
  expect(JSON.stringify({ topics }).length).toBeLessThan(256 * 1024);
  expect(outsideIssuesReadSchema.safeParse({ topics }).success).toBe(false);
  expect(outsideChangesReadSchema.safeParse({ changes }).success).toBe(false);
  expect(
    outsideReplySchema.safeParse({ issues: { source: 'Tracker', state: 'ok', topics } }).success,
  ).toBe(false);
  expect(
    outsideReplySchema.safeParse({ changes: { source: 'Review', state: 'ok', changes } }).success,
  ).toBe(false);
});

it('takes one outside change id to merge and only the answers the page can say', () => {
  expect(workbenchApi.outsideMerge).toBe('/api/outside/merge');
  expect(outsideMergeBodySchema.safeParse({ change: 'PR-7' }).success).toBe(true);
  for (const body of [{}, { change: 'a b' }, { change: 'PR-7', viewer: 'x' }])
    expect(outsideMergeBodySchema.safeParse(body).success).toBe(false);
  for (const answer of [
    { status: 'merged' },
    { status: 'merged', receipt: 'PR 7 merged' },
    { status: 'refused', code: 'checks_failed' },
    { status: 'pending' },
  ])
    expect(outsideActAnswerSchema.safeParse(answer).success).toBe(true);
  for (const answer of [
    { status: 'merged', receipt: 'a‮b' },
    { status: 'refused' },
    { status: 'refused', code: 'no spaces' },
    { status: 'busy' },
    { status: 'pending', head: 'x' },
  ])
    expect(outsideActAnswerSchema.safeParse(answer).success).toBe(false);
  for (const status of ['busy', 'timeout', 'error'])
    expect(outsideMergeReplySchema.safeParse({ status }).success).toBe(true);
  expect(outsideMergeReplySchema.safeParse({ status: 'busy', code: 'x' }).success).toBe(false);
  expect(outsideMergeReplySchema.safeParse({ status: 'held' }).success).toBe(false);
  expect(outsideStateSchema.safeParse({ merges: true }).success).toBe(true);
  expect(outsideStateSchema.safeParse({ merges: false }).success).toBe(false);
});
