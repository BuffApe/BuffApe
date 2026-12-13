// What the charts share: escaped text, a frame that scales by its viewBox and names itself to
// screen readers, colours only through CSS variables (with fallbacks), and numbers through Intl.

/** Text made safe inside SVG markup. */
export const escapeXml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );

/** The charts' colours: a page sets `--chart-1` and the rest to match its theme. */
export const COLOR = {
  series: 'var(--chart-1, #3b6fd8)',
  soft: 'var(--chart-2, #9db7ec)',
  grid: 'var(--chart-grid, #d0d4dc)',
  text: 'var(--chart-text, currentColor)',
  muted: 'var(--chart-muted, #6b7280)',
} as const;

/** Rounds a coordinate so the output is short and stable. */
export const at = (n: number): string => String(Math.round(n * 10) / 10);

/** A number as the locale writes it. */
export const formatNumber = (value: number, locale = 'en'): string =>
  new Intl.NumberFormat(locale).format(value);

/** Text at a point; `anchor` is `start`, `middle` or `end`. */
export function label(x: number, y: number, text: string, style: string): string {
  return `<text x="${at(x)}" y="${at(y)}" ${style}>${escapeXml(text)}</text>`;
}

/** The chart's frame: sized by its viewBox, an image with its title for screen readers. */
export function frame(width: number, height: number, title: string, body: string[]): string {
  const name = escapeXml(title);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${name}">`,
    `<title>${name}</title>`,
    ...body,
    '</svg>',
  ].join('\n');
}
