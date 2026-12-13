import { describe, expect, it } from 'vitest';
import { barsChart, funnelChart, lineChart, numberChart } from './charts.ts';

const named = (svg: string, title: string) => {
  expect(svg).toContain('role="img"');
  expect(svg).toContain(`aria-label="${title}"`);
  expect(svg).toContain(`<title>${title}</title>`);
  expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  expect(svg).not.toMatch(/#[0-9a-f]{6}"/);
};

describe('the charts', () => {
  it('a number', () => {
    const svg = numberChart({ title: 'People this week', value: 12345 });
    named(svg, 'People this week');
    expect(svg).toMatchInlineSnapshot(`
      "<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" role="img" aria-label="People this week">
      <title>People this week</title>
      <text x="100" y="56" text-anchor="middle" style="fill: var(--chart-text, currentColor); font-size: 40px">12,345</text>
      <text x="100" y="84" text-anchor="middle" style="fill: var(--chart-muted, #6b7280); font-size: 13px">People this week</text>
      </svg>"
    `);
    expect(numberChart({ title: 'x', value: 12345, locale: 'de' })).toContain('12.345');
  });

  it('a line', () => {
    const points = [
      { label: '1 Dec', value: 2 },
      { label: '2 Dec', value: 5 },
      { label: '3 Dec', value: 0 },
    ];
    const svg = lineChart({ title: 'Studio opened', points });
    named(svg, 'Studio opened');
    expect(svg).toMatchInlineSnapshot(`
      "<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" role="img" aria-label="Studio opened">
      <title>Studio opened</title>
      <line x1="24" y1="176" x2="376" y2="176" style="stroke: var(--chart-grid, #d0d4dc)"/>
      <text x="24" y="16" text-anchor="start" style="fill: var(--chart-muted, #6b7280); font-size: 11px">5</text>
      <polyline points="24,115.2 200,24 376,176" style="fill: none; stroke: var(--chart-1, #3b6fd8); stroke-width: 2"/>
      <text x="24" y="194" text-anchor="start" style="fill: var(--chart-muted, #6b7280); font-size: 11px">1 Dec</text>
      <text x="376" y="194" text-anchor="end" style="fill: var(--chart-muted, #6b7280); font-size: 11px">3 Dec</text>
      </svg>"
    `);
    expect(lineChart({ title: 'One', points: points.slice(0, 1) })).not.toContain('2 Dec');
    expect(lineChart({ title: 'None', points: [] })).toContain('points=""');
  });

  it('bars', () => {
    const bars = [
      { label: 'tests', value: 8 },
      { label: 'lint', value: 2 },
    ];
    const svg = barsChart({ title: 'Checks', bars });
    named(svg, 'Checks');
    expect(svg).toMatchInlineSnapshot(`
      "<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 64" role="img" aria-label="Checks">
      <title>Checks</title>
      <text x="150" y="23" text-anchor="end" style="fill: var(--chart-text, currentColor); font-size: 12px">tests</text>
      <rect x="160" y="10" width="192" height="18" rx="3" style="fill: var(--chart-1, #3b6fd8)"/>
      <text x="358" y="23" text-anchor="start" style="fill: var(--chart-muted, #6b7280); font-size: 12px">8</text>
      <text x="150" y="51" text-anchor="end" style="fill: var(--chart-text, currentColor); font-size: 12px">lint</text>
      <rect x="160" y="38" width="48" height="18" rx="3" style="fill: var(--chart-1, #3b6fd8)"/>
      <text x="214" y="51" text-anchor="start" style="fill: var(--chart-muted, #6b7280); font-size: 12px">2</text>
      </svg>"
    `);
    expect(barsChart({ title: 'None', bars: [] })).toContain('viewBox="0 0 400 36"');
  });

  it('a funnel', () => {
    const steps = [
      { label: 'Created', value: 4 },
      { label: 'Previewed', value: 2 },
      { label: 'Deployed', value: 1 },
    ];
    const svg = funnelChart({ title: 'From create to deploy', steps });
    named(svg, 'From create to deploy');
    expect(svg).toMatchInlineSnapshot(`
      "<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 152" role="img" aria-label="From create to deploy">
      <title>From create to deploy</title>
      <rect x="24" y="24" width="352" height="24" rx="3" style="fill: var(--chart-1, #3b6fd8)"/>
      <text x="24" y="19" text-anchor="start" style="fill: var(--chart-text, currentColor); font-size: 12px">Created</text>
      <text x="376" y="19" text-anchor="end" style="fill: var(--chart-muted, #6b7280); font-size: 12px">4 · 100%</text>
      <rect x="112" y="72" width="176" height="24" rx="3" style="fill: var(--chart-2, #9db7ec)"/>
      <text x="24" y="67" text-anchor="start" style="fill: var(--chart-text, currentColor); font-size: 12px">Previewed</text>
      <text x="376" y="67" text-anchor="end" style="fill: var(--chart-muted, #6b7280); font-size: 12px">2 · 50%</text>
      <rect x="156" y="120" width="88" height="24" rx="3" style="fill: var(--chart-2, #9db7ec)"/>
      <text x="24" y="115" text-anchor="start" style="fill: var(--chart-text, currentColor); font-size: 12px">Deployed</text>
      <text x="376" y="115" text-anchor="end" style="fill: var(--chart-muted, #6b7280); font-size: 12px">1 · 25%</text>
      </svg>"
    `);
    expect(funnelChart({ title: 'None', steps: [] })).toContain('viewBox="0 0 400 56"');
  });

  it('escapes every word it is given', () => {
    const svg = barsChart({ title: '<b>"A" & \'B\'</b>', bars: [{ label: '<script>', value: 1 }] });
    expect(svg).toContain('aria-label="&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;"');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).not.toContain('<script>');
  });
});
