// The campaign bar's part: only on a page whose `menu` is `hidden`; it marks the bar (the site
// sheet hides the menu beside the mark) and carries the first hero's main button, safe or nothing.
import type { RenderInput } from '@buffcore/contracts/content';
import { type FramePart, frameParts, type Html, type PartPage } from '@buffcore/publish';
import type { App } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { PAGE_KIND } from '../kind/index.ts';
import { campaignBar } from './index.ts';

const part = (campaignBar as unknown as { entries: Record<string, FramePart> }).entries[
  'site.campaign'
] as FramePart;

type PageRecord = NonNullable<RenderInput['record']>;
const page = (record: Partial<PageRecord> | null): PartPage => ({
  app: {} as App,
  locale: 'en',
  t: (key) => key,
  layout: 'site',
  record: record as PageRecord | null,
});
const draw = (record: Partial<PageRecord> | null) =>
  (part.render(page(record), {}) as Html | null)?.html ?? null;

const hero = (settings: { [key: string]: unknown }) => ({
  type: 'site.hero',
  version: 1,
  settings,
});

describe('the campaign bar', () => {
  it('sits at the top bar’s end of the site layout only, and passes the frame’s check', () => {
    expect(part).toMatchObject({ place: 'top_bar_end', layouts: ['site'] });
    expect(frameParts).toBeDefined();
  });

  it('draws nothing on the not-found page, another kind’s page or a page that keeps its menu', () => {
    expect(draw(null)).toBeNull();
    expect(draw({ kind: 'docs.doc', fields: { menu: 'hidden' }, body: [] })).toBeNull();
    expect(draw({ kind: PAGE_KIND, fields: { menu: 'shown' }, body: [] })).toBeNull();
    expect(draw({ kind: PAGE_KIND, fields: {}, body: [] })).toBeNull();
  });

  it('marks the bar, with the first hero’s main button when it has a safe one', () => {
    const hidden = { kind: PAGE_KIND, fields: { menu: 'hidden' } };
    expect(draw({ ...hidden, body: [] })).toBe('<span class="st-campaign"></span>');
    expect(
      draw({ ...hidden, body: [hero({ primaryLabel: 'Claim', primaryLink: '/claim?x=<"' })] }),
    ).toBe(
      '<span class="st-campaign"><a class="st-button st-primary" href="/claim?x=&lt;&quot;" translate="no">Claim</a></span>',
    );
    for (const settings of [
      { primaryLabel: 'Claim', primaryLink: 'javascript:alert(1)' },
      { primaryLabel: 7, primaryLink: '/x' },
      { primaryLabel: 'Claim', primaryLink: ['/x'] },
    ]) {
      expect(draw({ ...hidden, body: [hero(settings)] })).toBe('<span class="st-campaign"></span>');
    }
  });
});
