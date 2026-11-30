/**
 * Readability in jsdom: every word and icon on what is behind it, in one theme mode. Colors come
 * from the rendered styles (the stand-in Unistyles draws the real theme values), so a component
 * that reads the wrong token for a state fails here.
 */
import { contrastRatio, type NativeTheme, themes, toNative } from '@buffcore/tokens';
import { StyleSheet } from 'react-native-unistyles';

/** Every mode of every starter theme, as `[name, values]`. */
export const everyMode = (): [string, NativeTheme][] =>
  Object.values(themes).flatMap((theme) => {
    const native = toNative(theme) as unknown as Record<string, NativeTheme>;
    return Object.keys(native).map((mode) => [`${theme.key}-${mode}`, native[mode] as NativeTheme]);
  });

/** Draws what renders next in one theme mode. */
export function drawIn(name: string, values: NativeTheme): void {
  StyleSheet.configure({ themes: { [name]: values }, settings: { initialTheme: name } } as never);
}

/** Back to Neutral's light mode, as the other tests expect. */
export function resetMode(): void {
  drawIn('neutral-light', toNative(themes.neutral).light);
}

const hex = (css: string): string | null => {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(css);
  if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return null;
  return `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
};

/** The first solid background behind an element, or the page's when nothing paints one. */
function ground(el: Element, theme: NativeTheme): string {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const bg = node instanceof HTMLElement ? hex(node.style.backgroundColor) : null;
    if (bg) return bg;
  }
  return theme.color['surface-page'];
}

/**
 * Each word (4.5:1, 7:1 in the contrast mode) and each icon stroke (3:1) that falls short,
 * as "text on #ground is 3.2:1".
 */
export function unreadable(root: ParentNode, theme: NativeTheme): string[] {
  const text = theme.mode === 'contrast' ? 7 : 4.5;
  const problems: string[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
    const color = own ? hex(el.style.color) : null;
    if (color) {
      const r = contrastRatio(color, ground(el, theme));
      if (r < text) problems.push(`"${el.textContent}" is ${r.toFixed(2)}:1`);
    }
    const stroke = el.tagName.toLowerCase() === 'svg' ? el.getAttribute('stroke') : null;
    if (stroke?.startsWith('#')) {
      const r = contrastRatio(stroke, ground(el, theme));
      if (r < 3) problems.push(`an icon is ${r.toFixed(2)}:1`);
    }
  }
  return problems;
}
