/// <reference lib="dom" />
// Runs inside the scene page (Playwright sends its source): no imports or outer variables.
// The laid-out boxes the layout hints read (`layout-hints.ts`): each shown element with its box,
// its parent's layout and its own spacing. Reads only what the page has already laid out.

/** One shown element, in document order; `parent` is the index of its shown parent, or -1. */
export interface LayoutBox {
  parent: number;
  tag: string;
  /** `tag[role=…]` and a few words of its text, label or test id. */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Holds no text: an icon or a decoration, placed by eye. */
  bare: boolean;
  /** Drawn with a background, border or shadow: its box shows, not only its content. */
  framed: boolean;
  /** Placed over the flow on purpose: absolute, fixed or sticky, a dialog, menu, toast or popover. */
  layer: boolean;
  /** In the flow beside its siblings: not a layer, not inline, not floated. */
  flows: boolean;
  /** How it lays out its children: a flex row or column, block boxes stacked, or anything else. */
  flow: 'row' | 'column' | 'other';
  wrap: boolean;
  rtl: boolean;
  /** Its own `align-items` and `justify-content`, and `align-self` as its parent's child. */
  align: string;
  justify: string;
  self: string;
  /** Top, inline end, bottom, inline start; then the row and column gaps. */
  padding: [number, number, number, number];
  /** Each side's margin plus border, in the same order: the room it keeps outside its padding. */
  outside: [number, number, number, number];
  /** Each side's margin alone. */
  margin: [number, number, number, number];
  gap: [number, number];
  /** What makes two siblings the same component: tag, role, display, direction, corners, and its
   * children's tags and roles. */
  kind: string;
}

/** The boxes as JSON: Playwright's own transfer of hundreds of objects costs far more. */
export function measureLayout(): string {
  const layerRoles = ['dialog', 'alertdialog', 'menu', 'listbox', 'tooltip', 'alert', 'status'];
  const blockish = ['block', 'flex', 'grid', 'table', 'list-item', 'flow-root'];
  const boxes: LayoutBox[] = [];
  const shapes: string[] = [];
  const px = (value: string) => Number.parseFloat(value) || 0;
  const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const words = (el: Element) => {
    const text = textOf(el);
    const said =
      text || el.getAttribute('aria-label') || el.getAttribute('data-testid') || el.id || '';
    return said.length > 40 ? `${said.slice(0, 39)}…` : said;
  };
  const walk = (parent: Element, at: number) => {
    for (const el of parent.children) {
      if (!(el instanceof HTMLElement) || el.matches('script,style,template,noscript')) continue;
      if (el.getAttribute('aria-hidden') === 'true') continue;
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') continue;
      if (s.display === 'contents') {
        walk(el, at);
        continue;
      }
      const r = el.getBoundingClientRect();
      const role = el.getAttribute('role');
      const layer =
        ['absolute', 'fixed', 'sticky'].includes(s.position) ||
        layerRoles.includes(role ?? '') ||
        el.hasAttribute('popover') ||
        el.getAttribute('aria-modal') === 'true';
      const flex = s.display === 'flex' || s.display === 'inline-flex';
      const reversed = s.flexDirection.endsWith('reverse');
      const index = boxes.length;
      const rtl = s.direction === 'rtl';
      // Top, inline end, bottom, inline start.
      const sides = (top: string, right: string, bottom: string, left: string) => {
        const [t = 0, r = 0, b = 0, l = 0] = [top, right, bottom, left].map(px);
        return (rtl ? [t, l, b, r] : [t, r, b, l]) as [number, number, number, number];
      };
      const margin = sides(s.marginTop, s.marginRight, s.marginBottom, s.marginLeft);
      const border = sides(
        s.borderTopWidth,
        s.borderRightWidth,
        s.borderBottomWidth,
        s.borderLeftWidth,
      );
      const tag = el.tagName.toLowerCase();
      boxes.push({
        parent: at,
        tag,
        name: `${tag}${role ? `[role=${role}]` : ''} "${words(el)}"`,
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
        bare: !textOf(el),
        framed:
          !/^rgba\(.*, 0\)$|transparent/.test(s.backgroundColor) ||
          s.backgroundImage !== 'none' ||
          s.boxShadow !== 'none' ||
          border.some((width) => width > 0),
        layer,
        flows:
          !layer &&
          r.width >= 1 &&
          r.height >= 1 &&
          s.float === 'none' &&
          blockish.includes(s.display),
        flow:
          flex && !reversed
            ? s.flexDirection === 'row'
              ? 'row'
              : 'column'
            : ['block', 'flow-root', 'list-item'].includes(s.display)
              ? 'column'
              : 'other',
        wrap: flex && s.flexWrap !== 'nowrap',
        rtl,
        align: s.alignItems,
        justify: s.justifyContent,
        self: s.alignSelf,
        padding: sides(s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft),
        outside: margin.map((m, i) => m + (border[i] ?? 0)) as [number, number, number, number],
        margin,
        gap: [px(s.rowGap), px(s.columnGap)],
        kind: '',
      });
      shapes.push('');
      if (at >= 0) shapes[at] += `${tag}${role ?? ''},`;
      walk(el, index);
      const box = boxes[index];
      if (box)
        box.kind = [tag, role, s.display, s.flexDirection, s.borderRadius, shapes[index]].join('|');
    }
  };
  walk(document.body, -1);
  return JSON.stringify(boxes);
}
