// Four charts as plain SVG strings, for pages drawn on a server: a number, a line, bars and a
// funnel. Pure functions: the same input gives the same markup. Words come from the caller, already
// translated; numbers go through Intl in the caller's locale.
import { at, COLOR, formatNumber, frame, label } from './svg.ts';

export interface ChartText {
  /** What the chart shows, for its title and screen readers. */
  title: string;
  /** The locale numbers are written in (default `en`). */
  locale?: string;
}

const style = (fill: string, size: number, anchor = 'start') =>
  `text-anchor="${anchor}" style="fill: ${fill}; font-size: ${size}px"`;

/** One number, large, with its title beneath. */
export function numberChart({ title, locale, value }: ChartText & { value: number }): string {
  return frame(200, 100, title, [
    label(100, 56, formatNumber(value, locale), style(COLOR.text, 40, 'middle')),
    label(100, 84, title, style(COLOR.muted, 13, 'middle')),
  ]);
}

const W = 400;
const H = 200;
const PAD = 24;

/** A line over points in order (days, say), its highest value marked at the top. */
export function lineChart({
  title,
  locale,
  points,
}: ChartText & { points: readonly { label: string; value: number }[] }): string {
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = points.length > 1 ? (W - 2 * PAD) / (points.length - 1) : 0;
  const xy = points.map((p, i) => [PAD + i * step, H - PAD - (p.value / max) * (H - 2 * PAD)]);
  const line = xy.map(([x, y]) => `${at(x as number)},${at(y as number)}`).join(' ');
  const first = points[0];
  const last = points.at(-1);
  return frame(W, H, title, [
    `<line x1="${PAD}" y1="${H - PAD}" x2="${W - PAD}" y2="${H - PAD}" style="stroke: ${COLOR.grid}"/>`,
    label(PAD, PAD - 8, formatNumber(max, locale), style(COLOR.muted, 11)),
    `<polyline points="${line}" style="fill: none; stroke: ${COLOR.series}; stroke-width: 2"/>`,
    ...(first ? [label(PAD, H - 6, first.label, style(COLOR.muted, 11))] : []),
    ...(last && last !== first
      ? [label(W - PAD, H - 6, last.label, style(COLOR.muted, 11, 'end'))]
      : []),
  ]);
}

const ROW = 28;

/** Bars across, one per value, longest for the largest, each with its label and number. */
export function barsChart({
  title,
  locale,
  bars,
}: ChartText & { bars: readonly { label: string; value: number }[] }): string {
  const max = Math.max(1, ...bars.map((b) => b.value));
  const width = W - 160 - 48;
  const rows = bars.map((b, i) => {
    const y = i * ROW + 8;
    return [
      label(150, y + 15, b.label, style(COLOR.text, 12, 'end')),
      `<rect x="160" y="${y + 2}" width="${at((b.value / max) * width)}" height="18" rx="3" style="fill: ${COLOR.series}"/>`,
      label(
        160 + (b.value / max) * width + 6,
        y + 15,
        formatNumber(b.value, locale),
        style(COLOR.muted, 12),
      ),
    ].join('\n');
  });
  return frame(W, Math.max(ROW, bars.length * ROW) + 8, title, rows);
}

/** A funnel: one centred bar per step, as wide as its share of the first, with that share. */
export function funnelChart({
  title,
  locale,
  steps,
}: ChartText & { steps: readonly { label: string; value: number }[] }): string {
  const top = Math.max(1, steps[0]?.value ?? 0);
  const percent = new Intl.NumberFormat(locale ?? 'en', { style: 'percent' });
  const rows = steps.map((s, i) => {
    const width = (s.value / top) * (W - 2 * PAD);
    const y = i * 48 + 8;
    const share = `${formatNumber(s.value, locale)} · ${percent.format(s.value / top)}`;
    return [
      `<rect x="${at((W - width) / 2)}" y="${y + 16}" width="${at(width)}" height="24" rx="3" style="fill: ${i ? COLOR.soft : COLOR.series}"/>`,
      label(PAD, y + 11, s.label, style(COLOR.text, 12)),
      label(W - PAD, y + 11, share, style(COLOR.muted, 12, 'end')),
    ].join('\n');
  });
  return frame(W, Math.max(48, steps.length * 48) + 8, title, rows);
}
