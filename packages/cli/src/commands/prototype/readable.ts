// Can a person read every word on screen? The snapshot's rendered-text check, which a product's
// own scripts call too (`@buffcore/cli/readable`): each piece of visible text, in the colors the page
// draws, against what is drawn behind it, held to WCAG 2.2's contrast minimums.
import { readFileSync } from 'node:fs';
import { contrastRatio } from '@buffcore/tokens';
import type { Page } from 'playwright-core';
import { short } from './checks.ts';

/** The in-page part, as source: tsx's helpers never reach the page. */
const DRAWN_TEXT = readFileSync(new URL('./drawn-text.js', import.meta.url), 'utf8');

/** A color: red, green and blue from 0 to 255, alpha from 0 to 1. */
export type Rgba = readonly [number, number, number, number];

/** What an element paints under its children, and how much it fades them all. */
export interface Layer {
  background: Rgba;
  opacity: number;
  /** A background image or gradient: its colors are unknown. */
  image: boolean;
}

/** One piece of text on screen, as `drawn-text.js` measures it. */
export interface DrawnText {
  text: string;
  color: Rgba;
  /** From the text's element out to <html>: only the elements that paint or fade. */
  layers: Layer[];
  /** CSS pixels. */
  size: number;
  /** 400 is regular, 700 bold. */
  weight: number;
  /** Part of a disabled control. */
  disabled: boolean;
}

/** What a page shows: its text, and the color where nothing is painted. */
export interface Drawn {
  canvas: Rgba;
  texts: DrawnText[];
}

/** Text too faint to read: the ratio it has and needs, and the colors as drawn (#rrggbb). */
export interface Unreadable {
  text: string;
  ratio: number;
  needs: number;
  color: string;
  background: string;
}

/**
 * The contrast a piece of text needs (WCAG 2.2 AA): 4.5:1, or 3:1 for large text (24 px, or
 * 18.66 px bold). Disabled controls too: WCAG exempts them, but a child still reads the button
 * they are waiting on (the theme check holds `text-disabled` to 4.5:1 as well).
 */
export function needs({ size, weight }: Omit<DrawnText, 'text' | 'color' | 'layers'>) {
  return size >= 24 || (weight >= 700 && size >= 18.66) ? 3 : 4.5;
}

type Premultiplied = [number, number, number, number];
const premultiply = ([r, g, b, a]: Rgba): Premultiplied => [r * a, g * a, b * a, a];
const over = (top: Premultiplied, below: Premultiplied) =>
  top.map((v, i) => v + (below[i] ?? 0) * (1 - top[3])) as Premultiplied;
const hex = (channels: number[]) =>
  `#${channels.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/**
 * The color a pixel shows: `paint` (the text's color, or nothing for the ground beside it) inside
 * each layer from the text's element out, on the canvas. An element paints its background under
 * its children, then fades the whole by its opacity.
 */
export function drawnColor(paint: Rgba, layers: readonly Layer[], canvas: Rgba): string {
  let pixel = premultiply(paint);
  for (const { background, opacity } of layers)
    pixel = over(pixel, premultiply(background)).map((v) => v * opacity) as Premultiplied;
  return hex(over(pixel, [canvas[0], canvas[1], canvas[2], 1]).slice(0, 3));
}

/**
 * The text that falls short of its minimum. Text over an image or a gradient isn't measured, nor
 * text drawn in a color the theme sets aside (`setAsideWords` from `@buffcore/tokens`).
 */
export function unreadable(
  { canvas, texts }: Drawn,
  setAside: ReadonlySet<string> = new Set(),
): Unreadable[] {
  const found: Unreadable[] = [];
  for (const drawn of texts) {
    // The nearest layer that hides what is behind it: a solid background, or an image.
    if (drawn.layers.find((l) => l.image || l.background[3] === 1)?.image) continue;
    const color = drawnColor(drawn.color, drawn.layers, canvas);
    if (setAside.has(color)) continue;
    const background = drawnColor([0, 0, 0, 0], drawn.layers, canvas);
    const ratio = contrastRatio(color, background);
    const minimum = needs(drawn);
    if (ratio < minimum) found.push({ text: drawn.text, ratio, needs: minimum, color, background });
  }
  return found;
}

/** In words: `"Save": 2.45:1 (needs 3:1), #a1a1aa on #f4f4f5`. Never rounded up to pass. */
export function describe({ text, ratio, needs, color, background }: Unreadable): string {
  const shown = (Math.floor(ratio * 100) / 100).toFixed(2);
  return `"${short(text)}": ${shown}:1 (needs ${needs}:1), ${color} on ${background}`;
}

/** The text on screen in a page or a frame that falls short. */
export async function readText(
  page: Pick<Page, 'evaluate'>,
  setAside?: ReadonlySet<string>,
): Promise<Unreadable[]> {
  return unreadable(await page.evaluate<Drawn>(DRAWN_TEXT), setAside);
}

/**
 * Every piece of text on screen a person can't read well enough, in words, once each: its color
 * against what is drawn behind it, through every background and opacity, as the page draws them.
 * Skips text that is hidden, `aria-hidden`, off screen or over an image.
 */
export async function unreadableText(
  page: Pick<Page, 'evaluate'>,
  setAside?: ReadonlySet<string>,
): Promise<string[]> {
  return [...new Set((await readText(page, setAside)).map(describe))];
}
