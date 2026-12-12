/// <reference lib="dom" />

export type FontSample = {
  path: string;
  family: string;
  text: string;
  ignored: number;
  loaded: boolean;
  /** Bundled script fallbacks the element's stack names, for text in their script. */
  accepts: string[];
};
type Options = {
  families: string[];
  /** The theme's script fallbacks, `[script, family]`. */
  fallbacks: [string, string][];
  limit: number;
  deadline: number;
};

/** Runs in Chromium. Keep the first visible element for each stack, weight, style and mono role. */
export function fontSamples({ families, fallbacks, limit, deadline }: Options) {
  const end = performance.now() + (deadline - Date.now());
  const withinBudget = () => performance.now() < end;
  if (!withinBudget()) return { samples: [], frames: [] };
  const visible = (element: Element) => {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const rect = element.getBoundingClientRect();
    let left = Math.max(0, rect.left);
    let right = Math.min(innerWidth, rect.right);
    let top = Math.max(0, rect.top);
    let bottom = Math.min(innerHeight, rect.bottom);
    for (
      let at = element.parentElement;
      at && left < right && top < bottom;
      at = at.parentElement
    ) {
      const { overflowX, overflowY } = getComputedStyle(at);
      if (overflowX === 'visible' && overflowY === 'visible') continue;
      const clip = at.getBoundingClientRect();
      if (overflowX !== 'visible') {
        left = Math.max(left, clip.left);
        right = Math.min(right, clip.right);
      }
      if (overflowY !== 'visible') {
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
      }
    }
    return left < right && top < bottom;
  };
  const selectorFor = (element: Element) => {
    const path: string[] = [];
    for (let at = element; at.parentElement; at = at.parentElement) {
      if (getComputedStyle(at).clipPath !== 'none') return;
      const index = Array.prototype.indexOf.call(at.parentElement.children, at) + 1;
      path.unshift(`:nth-child(${index})`);
    }
    return [':root', ...path].join(' > ');
  };
  const samples: FontSample[] = [];
  const loaded = new Set(
    [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.toLowerCase()),
  );
  const bundled = new Set(
    [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replace(/^(["'])(.*)\1$/, '$2').toLowerCase()),
  );
  const writing: Record<string, RegExp> = {
    latin: /\p{Script=Latin}/u,
    ethiopic: /\p{Script=Ethiopic}/u,
    chinese: /\p{Script=Han}/u,
    korean: /\p{Script=Hangul}/u,
    japanese: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
    arabic: /\p{Script=Arabic}/u,
  };
  const stackFamilies = (stack: string) =>
    [...stack.matchAll(/\s*(?:"((?:\\.|[^"\\])*)"|([^,]+))\s*(?:,|$)/g)].map((m) =>
      (m[1]?.replace(/\\(["\\])/g, '$1') ?? m[2]?.trim() ?? '').toLowerCase(),
    );
  // A fallback face is only right for text in its own script, and only when the product ships it.
  const acceptedFallbacks = (stack: string, text: string) => {
    const named = new Set(stackFamilies(stack).slice(1));
    return fallbacks.flatMap(([script, family]) =>
      named.has(family.toLowerCase()) &&
      bundled.has(family.toLowerCase()) &&
      writing[script]?.test(text)
        ? [family]
        : [],
    );
  };
  const seen = new Set<string>();
  const declared = new Map(families.map((family) => [family.toLowerCase(), family]));
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  for (
    let element: Element | null = document.body;
    element && samples.length < limit && withinBudget();
    element = walker.nextNode() as Element | null
  ) {
    const node = Array.from(element.childNodes).find(
      (node): node is Text => node instanceof Text && !!node.data.slice(0, 200).trim(),
    );
    if (!node) continue;
    const prefix = node.data.slice(0, 200);
    const meaningful = prefix.replace(/[\p{P}\p{Z}\s]/gu, '');
    if (!meaningful) continue;
    const { fontFamily: stack, fontWeight, fontStyle } = getComputedStyle(element);
    const first = /^(?:"((?:\\.|[^"\\])*)"|([^,]+))/.exec(stack);
    const family = first?.[1]?.replace(/\\(["\\])/g, '$1') ?? first?.[2]?.trim() ?? '';
    const expected = declared.get(family.toLowerCase());
    const key = [stack, fontWeight, fontStyle, !!element.closest('code,kbd,samp,pre')].join('\0');
    if (!expected || seen.has(key) || !visible(element)) continue;
    const path = selectorFor(element);
    if (!path) continue;
    seen.add(key);
    samples.push({
      path,
      family: expected,
      text: prefix.trim().replace(/\s+/g, ' ').slice(0, 48),
      loaded: loaded.has(family.toLowerCase()),
      accepts: acceptedFallbacks(stack, prefix),
      // Count the unsampled tail as fallback. Other children can also contribute unknown glyphs.
      ignored: element.childNodes.length > 1 ? Infinity : node.length - meaningful.length,
    });
  }
  const frames =
    samples.length < limit && withinBudget()
      ? Array.from(document.querySelectorAll('iframe'), (frame) => withinBudget() && visible(frame))
      : [];
  return { samples, frames };
}
