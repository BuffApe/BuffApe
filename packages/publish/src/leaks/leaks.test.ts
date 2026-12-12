// @vitest-environment node
// CT8: nothing unpublished leaks. One product with publish, docs, the blog and site holds, for each
// kind and in two languages, a draft, a scheduled draft, a live record's newer draft, a record
// taken down and one deleted, and campaign pages outside their dates: on their own, as a live
// page's translation, and as a live page moved to a new path (`test/fixtures.ts`). Every output a
// reader can get (`test/outputs.ts`) is collected; no marker may appear in any part of it, and each
// output must show the live text. Then the drafts are published and everything is collected again:
// every part that would show a published draft must show a marker, so no URL's check passes by
// seeing nothing, or on a sibling's marker.
//
// Accepted limits, not collected: the blog's `latestPosts` (no output uses it yet), the site's root
// `/` (the page door can't route it until CT18b; CT26 covers it then), and block kinds a product
// adds (their renderers' own text).

import type { TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPublicMedia } from '../media/public-read.ts';
import { createLeakApp } from './test/app.ts';
import { owner, publishDrafts, type Seeded, seed } from './test/fixtures.ts';
import { Collector, OUTPUTS, type Output, type Part } from './test/outputs.ts';

/** The markers and hidden uploads in a part's text. */
function leaksIn(output: Output, text: string, seeded: Seeded): string[] {
  const gated = output.gates !== false;
  const words = text.match(gated ? /zz(?:leak|gate)[a-z]*/gi : /zzleak[a-z]*/gi) ?? [];
  const ids = [seeded.uploads.hidden, ...(gated ? [seeded.uploads.campaign] : [])];
  const lower = text.toLowerCase();
  return [...new Set([...words, ...ids.filter((id) => lower.includes(id))])].sort();
}

type Collected = Map<Output, Part[]>;

async function collect(t: TestApp, seeded: Seeded, writer: Seeded['writers'][number]) {
  const collector = new Collector(t, seeded, writer);
  const found: Collected = new Map();
  for (const output of OUTPUTS) found.set(output, await output.collect(collector));
  return found;
}

describe('nothing unpublished leaks', () => {
  let t: TestApp;
  let seeded: Seeded;
  let before: Collected;
  let after: Collected;
  beforeAll(async () => {
    t = await createLeakApp();
    seeded = await seed(t);
    before = await collect(t, seeded, seeded.writers[0]);
    await publishDrafts(t, seeded);
    after = await collect(t, seeded, seeded.writers[1]);
  }, 240_000);
  afterAll(() => t?.close());

  it('no output a reader can get holds a marker, and every output shows the live text', () => {
    const leaks: Record<string, string[]> = {};
    const missing: Record<string, string[]> = {};
    for (const [output, parts] of before) {
      for (const part of parts) {
        const found = leaksIn(output, part.text, seeded);
        if (found.length) leaks[`${output.name}: ${part.id}`] = found;
      }
      const text = parts.map((part) => part.text).join('\n');
      const absent = output.shows(seeded).filter((word) => !text.includes(word));
      if (absent.length) missing[output.name] = absent;
    }
    expect(leaks).toEqual({});
    expect(missing).toEqual({});
  });

  it('can fail: once the drafts go live, every part that would show one shows a marker', () => {
    const blind: string[] = [];
    const controls: Record<string, number> = {};
    for (const [output, parts] of after) {
      const controlled = parts.filter((part) => output.reveals?.(seeded, part.id) ?? true);
      controls[output.name] = controlled.length;
      for (const part of controlled) {
        if (!leaksIn(output, part.text, seeded).length) blind.push(`${output.name}: ${part.id}`);
      }
    }
    expect(blind).toEqual([]);
    // Every output has controls, and every control the fixtures name was asked for.
    expect(Object.entries(controls).filter(([, count]) => count === 0)).toEqual([]);
    const pages = new Set(after.get(OUTPUTS[0] as Output)?.map((part) => part.id));
    expect([...seeded.reveal.pages].filter((path) => !pages.has(path))).toEqual([]);
  });

  it('serves a picture only while a page shown now holds it, reading its holders in batches', async () => {
    const ctx = t.app.ctx({ actor: owner });
    // Held by campaign pages only, none of them shown: every holder is read, a batch at a time.
    const gated = await isPublicMedia(ctx, seeded.uploads.campaign, 1);
    expect(gated.yes).toBe(false);
    expect(gated.until?.getTime()).toBeGreaterThan(Date.now());
    expect((await isPublicMedia(ctx, seeded.uploads.hidden, 1)).yes).toBe(true);
  });
});
