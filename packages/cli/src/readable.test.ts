// The rendered-text check's math: the colors a page draws through backgrounds and opacity, the
// contrast each piece of text needs, and how a problem reads.
import { expect, describe as group, it } from 'vitest';
import {
  type DrawnText,
  describe,
  drawnColor,
  type Layer,
  needs,
  type Rgba,
  unreadable,
} from './commands/prototype/readable.ts';

const white: Rgba = [255, 255, 255, 1];
const black: Rgba = [0, 0, 0, 1];
const none: Rgba = [0, 0, 0, 0];
const paint = (background: Rgba, opacity = 1, image = false): Layer => ({
  background,
  opacity,
  image,
});
const text = (over: Partial<DrawnText>): DrawnText => ({
  text: 'Save',
  color: black,
  layers: [paint(white)],
  size: 16,
  weight: 400,
  disabled: false,
  ...over,
});

group('the colors a page draws', () => {
  it('is the text color on a solid background', () => {
    expect(drawnColor(black, [paint(white)], white)).toBe('#000000');
    expect(drawnColor(none, [paint([18, 20, 22, 1])], white)).toBe('#121416');
  });

  it('blends a see-through text color with what is behind it', () => {
    expect(drawnColor([0, 0, 0, 0.5], [paint(white)], white)).toBe('#808080');
  });

  it('fades a control and its text into the page by the control’s opacity', () => {
    // White text on a black button at half opacity, on a white page.
    const layers = [paint(black, 0.5), paint(white)];
    expect(drawnColor(white, layers, white)).toBe('#ffffff');
    expect(drawnColor(none, layers, white)).toBe('#808080');
  });

  it('fades by every ancestor’s opacity, and shows the canvas where nothing is painted', () => {
    const layers = [paint(none, 0.5), paint(none, 0.5)];
    expect(drawnColor(black, layers, white)).toBe('#bfbfbf');
    expect(drawnColor(none, [], [18, 20, 22, 1])).toBe('#121416');
  });

  it('lays a see-through background over the one behind it', () => {
    expect(drawnColor(none, [paint([0, 0, 0, 0.5]), paint(white)], white)).toBe('#808080');
  });
});

group('the contrast text needs (WCAG 2.2 AA)', () => {
  it('is 4.5:1 for text, disabled controls too, and 3:1 for large text', () => {
    expect(needs({ size: 16, weight: 400, disabled: false })).toBe(4.5);
    expect(needs({ size: 24, weight: 400, disabled: false })).toBe(3);
    expect(needs({ size: 23.9, weight: 400, disabled: false })).toBe(4.5);
    expect(needs({ size: 18.66, weight: 700, disabled: false })).toBe(3);
    expect(needs({ size: 18.66, weight: 600, disabled: false })).toBe(4.5);
    expect(needs({ size: 18, weight: 700, disabled: false })).toBe(4.5);
    expect(needs({ size: 12, weight: 400, disabled: true })).toBe(4.5);
    expect(needs({ size: 24, weight: 400, disabled: true })).toBe(3);
  });

  it('finds text under its minimum, and passes text at it', () => {
    const grey = (hex: number): Rgba => [hex, hex, hex, 1];
    const found = unreadable({
      canvas: white,
      texts: [
        text({ text: 'Readable', color: grey(0x76) }), // 4.54:1
        text({ text: 'Faint', color: grey(0x77) }), // 4.48:1
        text({ text: 'Large', color: grey(0x94), size: 24 }), // 3.03:1
        text({ text: 'Disabled', color: grey(0x76), disabled: true }), // 4.54:1
        text({ text: 'Too pale', color: grey(0xa0), disabled: true }), // 2.62:1
      ],
    });
    expect(found.map((f) => [f.text, f.needs])).toEqual([
      ['Faint', 4.5],
      ['Too pale', 4.5],
    ]);
    expect(found[0]).toMatchObject({ color: '#777777', background: '#ffffff' });
  });

  it('skips only words drawn in a color the theme sets aside', () => {
    const orange: Rgba = [0xb2, 0x5e, 0x00, 1];
    const tint: Rgba = [0xff, 0xf0, 0xe0, 1];
    const drawn = {
      canvas: white,
      texts: [
        text({ text: 'Signed out', color: orange, layers: [paint(tint)] }), // 4.18:1
        text({ text: 'Faint', color: [0x77, 0x77, 0x77, 1] }),
      ],
    };
    expect(unreadable(drawn).map((f) => f.text)).toEqual(['Signed out', 'Faint']);
    expect(unreadable(drawn, new Set(['#b25e00'])).map((f) => f.text)).toEqual(['Faint']);
  });

  it('measures text over an image only when a solid background covers the image', () => {
    const faint: Rgba = [200, 200, 200, 1];
    const found = unreadable({
      canvas: white,
      texts: [
        text({ text: 'On a photo', color: faint, layers: [paint(none, 1, true)] }),
        text({ text: 'On a card', color: faint, layers: [paint(white), paint(none, 1, true)] }),
      ],
    });
    expect(found.map((f) => f.text)).toEqual(['On a card']);
  });
});

group('a problem in words', () => {
  it('names the words, the ratio it has and needs, and the colors, never rounded up', () => {
    const problem = { text: 'Save note', needs: 4.5, color: '#777777', background: '#ffffff' };
    expect(describe({ ...problem, ratio: 4.4999 })).toBe(
      '"Save note": 4.49:1 (needs 4.5:1), #777777 on #ffffff',
    );
  });
});
