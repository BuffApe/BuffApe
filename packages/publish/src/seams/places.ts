// Places in the frame (the seam, contract 3's `PLACES`): a product or a piece adds a part at a
// named place (the head, the top bar's end, before and after the content, the sidebar's foot, the
// footer) from its own code. A part is code, never content: it renders with `html\`…\``, which
// escapes every value, so a record's title or field reaches a place only as text.
//
// Consent: nothing in the repository asks a signed-out visitor for consent yet (the `consent`
// module records an account's or a profile's consent), and pages are cached for every visitor. So
// a part that names a consent purpose renders inert, inside `<template data-consent="…">`: a
// browser neither runs nor loads anything in it. A visitor consent banner, when one exists, moves
// it into the page once the visitor agrees. Any part that loads something (a script, a frame, a
// picture, media) must name one, in every place: checked at start in its code and at render in
// its markup. In the head, a part without one may hold only `meta` and `link` tags (a site
// verification, a preload). The page's security policy is the page door's and no part changes
// it: a script loads only from the site itself.
import {
  LAYOUTS,
  type Layout,
  PLACES,
  type Place,
  type PlacedPart,
  type RenderInput,
} from '@buffcore/contracts/content';
import { type App, type Ctx, registry } from '@buffcore/server';
import { EMPTY, type Html, html } from '../render/html.ts';

/** A message in the reader's language. */
export type PartWords = (key: string, values?: Record<string, unknown>) => string;

/** What a part reads: the page it is drawn on. */
export interface PartPage {
  app: App;
  /** The language the reader asked for. */
  locale: string;
  t: PartWords;
  layout: Layout;
  /** The record shown (its title, path, fields), or null on the not-found page. */
  record: RenderInput['record'] | null;
}

/** A part a product places in the frame. */
export interface FramePart {
  place: Place;
  /** The layouts it shows in; every layout when left out. */
  layouts?: readonly Layout[];
  /**
   * The consent purpose it waits for (`analytics`, `marketing`): until the visitor gives it, the
   * part is inert. Required in the head.
   */
  consent?: string;
  /** Its settings, given back to `render`. */
  settings?: Record<string, unknown>;
  /** Its markup, made with `html\`…\`` (values escaped), or null to leave it out on this page. */
  render(page: PartPage, settings: Record<string, unknown>): Html | null;
}

const PURPOSE = /^[a-z][a-z0-9_]{0,39}$/;

/** Markup that loads something: a script, a frame, a picture, media or an embed. */
const LOADS = /<(script|iframe|img|picture|video|audio|source|embed|object)\b/i;

/** Markup that is only `meta` and `link` tags, what a head part without consent may hold. */
const onlyMetaAndLinks = (markup: string) =>
  markup.replace(/<(meta|link)\b[^<>]*>/gi, '').trim() === '';

/**
 * The start's check on a part: a place the frame has, known layouts, a purpose's form, and a
 * purpose for a part whose code writes something that loads.
 */
export function checkPart(def: FramePart, key: string): string | undefined {
  if (!(PLACES as readonly string[]).includes(def.place))
    return `part "${key}" names place "${def.place}", which the frame doesn't have`;
  const layout = def.layouts?.find((l) => !(LAYOUTS as readonly string[]).includes(l));
  if (layout) return `part "${key}" names layout "${layout}", which the frame doesn't have`;
  if (def.consent !== undefined && !PURPOSE.test(def.consent))
    return `part "${key}" names consent "${def.consent}": use a short lowercase purpose`;
  if (def.consent === undefined && LOADS.test(String(def.render)))
    return `part "${key}" loads a script, frame or picture, so it must name the consent it waits for`;
}

/** The parts in the frame, by a key of the adder's choosing (`<key>.<name>`). */
export const frameParts = registry<FramePart>('publish.parts', { check: checkPart });

/** The parts placed on a page of this layout, by place, in composition order. */
export async function placedParts(ctx: Ctx, layout: Layout): Promise<RenderInput['places']> {
  const places: Partial<Record<Place, PlacedPart[]>> = {};
  for (const [key, def] of frameParts.entries(ctx.app)) {
    if (def.layouts && !def.layouts.includes(layout)) continue;
    const list = places[def.place] ?? [];
    list.push({ part: key, settings: def.settings ?? {}, consent: def.consent ?? null });
    places[def.place] = list;
  }
  return places;
}

/** One placed part's markup from its registered part, or null when none is registered. */
export function partMarkup(placed: PlacedPart, page: PartPage): Html | null {
  const def = frameParts.entries(page.app).get(placed.part);
  return def ? def.render(page, placed.settings) : null;
}

/**
 * What the frame puts at a place for one part, whoever answered its markup: nothing for a part
 * that throws or ends a `<template>`, or one without a consent purpose that loads something, or
 * that holds more than `meta` and `link` tags in the head; a part with one, inert inside
 * `<template data-consent>`; any other, as it is.
 */
export function placePart(
  placed: PlacedPart,
  place: Place,
  markup: (placed: PlacedPart) => Html | null,
): Html {
  let out: Html | null;
  try {
    out = markup(placed);
  } catch {
    return EMPTY;
  }
  if (!out?.html || /<\/template/i.test(out.html)) return EMPTY;
  if (!placed.consent) {
    if (LOADS.test(out.html)) return EMPTY;
    if (place === 'head' && !onlyMetaAndLinks(out.html)) return EMPTY;
    return out;
  }
  return html`<template data-consent="${placed.consent}" data-part="${placed.part}">${out}</template>`;
}
