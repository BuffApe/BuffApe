/// <reference lib="dom" />
// Runs inside the scene page (Playwright sends its source): no imports or outer variables.
import type { Measured } from './checks.ts';

/** What the page shows: its visible text, what clips its content, and what can be tapped. */
export function measure(): Measured {
  const interactive =
    'a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"]),' +
    '[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[role=slider]';
  const name = (el: Element) => {
    const role = el.getAttribute('role');
    return `${el.tagName.toLowerCase()}${role ? `[role=${role}]` : ''}`;
  };
  const textOf = (el: Element) =>
    ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
  // Shown on screen; text also needs to be opaque to be read.
  const shown = (el: Element, opaque = false) =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: opaque });

  const texts: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    const parent = node.parentElement;
    // Text marked translate="no" (content shown as JSON) is data, not interface text.
    const skip = 'script,style,noscript,template,textarea,option,[translate="no"]';
    if (!text || !parent || parent.closest(skip)) continue;
    if (shown(parent, true)) texts.push(text);
  }

  const clips: Measured['clips'] = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') || el.matches('input,textarea,select')) continue;
    const style = getComputedStyle(el);
    // Text cut off on purpose hides nothing by mistake: an ellipsis on a line, or a line clamp
    // (React Native Web's `numberOfLines`) on the lines below the last one shown.
    const clamped = (style.getPropertyValue('-webkit-line-clamp') || 'none') !== 'none';
    const clipsX =
      (style.overflowX === 'hidden' || style.overflowX === 'clip') &&
      style.textOverflow !== 'ellipsis';
    const clipsY = (style.overflowY === 'hidden' || style.overflowY === 'clip') && !clamped;
    if (!clipsX && !clipsY) continue;
    // An axis that scrolls (`auto`, `scroll`) hides nothing: only the clipping axes count.
    const box = { width: el.clientWidth, height: el.clientHeight };
    const content = {
      width: clipsX ? el.scrollWidth : box.width,
      height: clipsY ? el.scrollHeight : box.height,
    };
    if (content.width <= box.width && content.height <= box.height) continue;
    if (shown(el)) clips.push({ element: name(el), text: textOf(el).slice(0, 200), box, content });
  }

  const targets: Measured['targets'] = [];
  for (const el of document.body.querySelectorAll(interactive)) {
    const { width, height } = el.getBoundingClientRect();
    if (width === 0 || height === 0 || !shown(el)) continue;
    const label =
      el.getAttribute('aria-label') ||
      textOf(el) ||
      el.getAttribute('placeholder') ||
      el.getAttribute('title') ||
      '';
    targets.push({ element: name(el), label: label.slice(0, 60), width, height });
  }

  // Boxes that run past the viewport's inline edges, or past an ancestor that clips them, with no
  // scrolling ancestor to reach them by. Text cut off with an ellipsis is meant, not found.
  const edges: Measured['edges'] = [];
  const out = new Set<Element>();
  const viewport = document.documentElement.clientWidth;
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg,[aria-hidden=true]')) continue;
    // Only the outermost box that sticks out: what is inside it goes with it.
    if (el.parentElement && out.has(el.parentElement)) {
      out.add(el);
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1 || !shown(el)) continue;
    const own = getComputedStyle(el);
    let from = 0;
    let to = viewport;
    let scrolls = false;
    let ellipsis = false;
    let position = own.position;
    for (let up = el.parentElement; up && up !== document.documentElement; up = up.parentElement) {
      if (position === 'fixed') break;
      const style = getComputedStyle(up);
      // A box placed absolutely is clipped only from its containing block up.
      if (position === 'absolute' && style.position === 'static') continue;
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        scrolls = true;
        break;
      }
      if (style.overflowX === 'hidden' || style.overflowX === 'clip') {
        const box = up.getBoundingClientRect();
        from = Math.max(from, box.left + up.clientLeft);
        to = Math.min(to, box.left + up.clientLeft + up.clientWidth);
        if (style.textOverflow === 'ellipsis') ellipsis = true;
      }
      position = style.position;
    }
    const meant = ellipsis && own.display === 'inline' && !el.matches(interactive);
    if (scrolls || meant || (rect.left >= from - 1 && rect.right <= to + 1)) continue;
    out.add(el);
    edges.push({
      element: name(el),
      text: textOf(el).slice(0, 60),
      left: rect.left,
      right: rect.right,
      from,
      to,
    });
  }
  return { texts, clips, targets, edges };
}
