// Runs inside a page: `readable.ts` reads this file and sends it as it is, so no build step's
// helpers reach the page. It lists each piece of text on screen with what is drawn behind it;
// `readable.ts` works out the colors a person sees and holds them to WCAG's contrast minimums.
(() => {
  const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const colors = new Map();
  /** Any CSS color (rgb, oklch, color-mix…) as [r, g, b, alpha 0–1], through one canvas pixel. */
  const rgba = (css) => {
    if (!colors.has(css)) {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = css;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
      colors.set(css, [r, g, b, a / 255]);
    }
    return colors.get(css);
  };

  // What shows where nothing is painted: the canvas color in the page's color scheme.
  const probe = document.createElement('div');
  probe.style.backgroundColor = 'Canvas';
  document.documentElement.append(probe);
  const canvas = rgba(getComputedStyle(probe).backgroundColor);
  probe.remove();

  /** What each element paints under its children, from the element out; only layers that change the color. */
  const chains = new Map();
  const layersOf = (el) => {
    if (!el) return [];
    if (!chains.has(el)) {
      const style = getComputedStyle(el);
      const layer = {
        background: rgba(style.backgroundColor),
        opacity: Number(style.opacity),
        image: style.backgroundImage !== 'none',
      };
      const outer = layersOf(el.parentElement);
      const paints = layer.background[3] > 0 || layer.opacity < 1 || layer.image;
      chains.set(el, paints ? [layer, ...outer] : outer);
    }
    return chains.get(el);
  };

  /**
   * On screen, as the screenshot frames it: inside the viewport and not cut away by an ancestor
   * that clips or scrolls. A box of a pixel or less (the screen-reader-only pattern) is not seen.
   */
  const onScreen = (node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    let [left, top] = [Math.max(box.left, 0), Math.max(box.top, 0)];
    let [right, bottom] = [Math.min(box.right, innerWidth), Math.min(box.bottom, innerHeight)];
    // <body> and <html> clip the viewport, which is already counted.
    for (let el = node.parentElement; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      const edge = el.getBoundingClientRect();
      if (style.overflowX !== 'visible')
        [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      if (style.overflowY !== 'visible')
        [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
    }
    return right - left > 1 && bottom - top > 1;
  };

  const skip = 'script,style,noscript,template,textarea,select,svg,[aria-hidden="true"]';
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    const el = node.parentElement;
    if (!text || !el || el.closest(skip)) continue;
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    if (!onScreen(node)) continue;
    const style = getComputedStyle(el);
    const color = rgba(style.color);
    if (color[3] === 0 && el.closest('label')) continue;
    texts.push({
      text: text.slice(0, 80),
      color,
      layers: layersOf(el),
      size: Number.parseFloat(style.fontSize),
      weight: Number(style.fontWeight),
      disabled: Boolean(el.closest('[aria-disabled="true"], :disabled')),
    });
  }
  return { canvas, texts };
})();
