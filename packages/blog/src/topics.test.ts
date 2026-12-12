// Topic names in any script: one slug rule (in JavaScript), and a topic page finds its posts by the
// exact names whose slug matches, so Turkish, Greek and decomposed letters reach their page.

import type { TestApp } from '@buffcore/modules/testing';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authorHandle, authorTag } from './authors.ts';
import { TopicName, topicSlug } from './kind.ts';

const ID = '01900000-0000-7000-8000-00000000abcd';

import { createApp, livePost } from './testing.ts';

describe('topics in every script', () => {
  let t: TestApp;
  const get = (url: string) => t.server.inject({ method: 'GET', url });
  const topicAt = (name: string) => `/blog/topics/${encodeURIComponent(topicSlug(name))}`;

  beforeAll(async () => {
    t = await createApp();
    await livePost(t, '/blog/istanbul', { title: 'Bosphorus', fields: { topics: ['İstanbul'] } });
    await livePost(t, '/blog/sofos', { title: 'Wisdom', fields: { topics: ['ΣΟΦΟΣ'] } });
    // "Café" written with a combining accent (decomposed): its slug is the composed one.
    await livePost(t, '/blog/cafe', { title: 'Coffee', fields: { topics: ['Cafe\u0301'] } });
    await livePost(t, '/blog/hindi', { title: 'Hindi', fields: { topics: ['हिन्दी लेख'] } });
    await livePost(t, '/blog/arabic', { title: 'Arabic', fields: { topics: ['عَرَبِيّ'] } });
    await drainJobs(t.app);
  });
  afterAll(() => t?.close());

  it('makes one slug, the same in every language', () => {
    expect(topicSlug('İstanbul')).toBe('i̇stanbul');
    expect(topicSlug('ΣΟΦΟΣ')).toBe('σοφος');
    expect(topicSlug('Cafe\u0301')).toBe('caf\u00e9');
    expect(topicSlug('Release notes')).toBe('release-notes');
    expect(authorHandle(ID, 'Zoë  O’Neil')).toBe(`zoë-o-neil-${authorTag(ID)}`);
    expect(authorHandle(ID, '!!!')).toBe(`author-${authorTag(ID)}`);
    expect(authorTag(ID)).toMatch(/^[0-9a-f]{6}$/);
  });

  it('takes letters with their marks as a topic name', () => {
    for (const name of ['हिन्दी लेख', 'عَرَبِيّ', 'Cafe\u0301', 'Q4-2026']) {
      expect(TopicName.safeParse(name).success).toBe(true);
    }
    for (const name of ['\u0301abc', 'a  b', 'a_b', '-a']) {
      expect(TopicName.safeParse(name).success).toBe(false);
    }
  });

  it('answers each topic page with its own name as the title', async () => {
    const cases = [
      ['İstanbul', 'Bosphorus'],
      ['ΣΟΦΟΣ', 'Wisdom'],
      ['Cafe\u0301', 'Coffee'],
      ['हिन्दी लेख', 'Hindi'],
      ['عَرَبِيّ', 'Arabic'],
    ] as const;
    for (const [name, title] of cases) {
      const res = await get(topicAt(name));
      expect([name, res.statusCode]).toEqual([name, 200]);
      expect(res.body).toContain(`<h1 class="pp-title" translate="no">${name}</h1>`);
      expect(res.body).toContain(`>${title}</span>`);
    }
  });

  it('moves a slug written another way to its own, and has no page for a topic no post holds', async () => {
    const decomposed = await get(`/blog/topics/${encodeURIComponent('cafe\u0301')}`);
    expect([decomposed.statusCode, decomposed.headers.location]).toEqual([301, topicAt('Café')]);
    const capital = await get('/blog/topics/%CE%A3%CE%9F%CE%A6%CE%9F%CE%A3');
    expect(capital.statusCode).toBe(301);
    for (const path of [
      '/blog/topics/istanbul',
      '/blog/topics/nothing',
      '/blog/topics/nothing/page/2',
    ]) {
      expect([path, (await get(path)).statusCode]).toEqual([path, 404]);
    }
  });
});
