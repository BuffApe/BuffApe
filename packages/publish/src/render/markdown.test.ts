// The Markdown subset under hostile input: bounded time at the largest paragraph, and no
// placeholder ever left in what it writes.
import { describe, expect, it } from 'vitest';
import { markdown } from './markdown.ts';

/** A paragraph block's largest text (`paragraph`'s schema). */
const MAX = 20_000;
const fill = (unit: string, tail = '') =>
  unit.repeat(Math.floor((MAX - tail.length) / unit.length)) + tail;

const WORST = [
  fill('['),
  fill('[a'),
  fill('[a]('),
  fill(' ', 'x').replace(/^ /, '-'),
  `- ${fill(' ', '\u2028x').slice(2)}`,
  `\`\`\`${fill(' ', 'x').slice(3)}`,
  fill('*'),
  fill('**a'),
  fill('_a'),
  fill('`a'),
  fill('a*'),
  fill('*a '),
  fill('1. '),
  fill('a', '\n').repeat(1),
];

describe('markdown at its largest', () => {
  it('renders each worst case of the largest paragraph in under 200 ms in all (the old patterns took over 400)', () => {
    for (const text of WORST) expect(text.length).toBeLessThanOrEqual(MAX);
    markdown(WORST[0] as string);
    const start = performance.now();
    for (const text of WORST) markdown(text);
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('draws a code span inside a link label as code inside the link', () => {
    expect(markdown('[`x`](/a) and [**b** `c`](https://e.example)').html).toBe(
      '<p><a href="/a"><code>x</code></a> and <a href="https://e.example"><strong>b</strong> <code>c</code></a></p>',
    );
  });

  it('never leaves a placeholder in what it writes', () => {
    const parts = [
      '`',
      '[',
      ']',
      '(',
      ')',
      '/a',
      '*',
      '_',
      '\u0000',
      '0',
      '\u00001\u0000',
      'x',
      ' ',
    ];
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed;
    };
    for (let i = 0; i < 2000; i++) {
      let text = '';
      for (let j = next() % 24; j > 0; j--) text += parts[next() % parts.length];
      expect(markdown(text).html, JSON.stringify(text)).not.toContain('\u0000');
    }
  });
});
