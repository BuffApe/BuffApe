// The Brand step's looks of the product's own (design/looks.ts) and the study behind them
// (design/references.md): what the studio reads to show the progress and the three cards.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { applyLookChange, extendTheme, themes } from '@buffcore/tokens';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadLooks, lookFacts, readStudy } from './commands/design/looks.ts';
import { starterBrand } from './commands/design/starter.ts';
import { stepContext } from './commands/ui/chat/step-context.ts';

const tokensUrl = import.meta.resolve('@buffcore/tokens');

const LOOKS = `import { extendTheme, themes } from '${tokensUrl}';
const look = (base, key, label, brand) => ({
  theme: extendTheme(themes[base], {
    key,
    label,
    color: { light: { 'brand-solid': brand }, dark: { 'brand-solid': brand } },
    radius: { 'radius-control': 6 },
  }),
  line: label + ' says hello.',
  voice: 'Short and plain.',
});
export const looks = [
  look('warm', 'paper', 'Paper and ink', '#c2410c'),
  look('clear', 'desk', 'Morning desk', '#3f7d5a'),
  look('bold', 'night', 'Night shift', '#9d8cff'),
  { theme: { key: 'loose' }, line: 'Not a theme from a starter.', voice: '' },
];
`;

let root: string;
const write = async (file: string, text: string) => {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), text);
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ape-looks-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the looks of the product’s own', () => {
  it('loads the looks that extend a starter, and leaves out the rest', async () => {
    await write('design/looks.ts', LOOKS);
    const looks = await loadLooks(root);
    expect(looks.map((look) => look.theme.key)).toEqual(['paper', 'desk', 'night']);
  }, 60_000);

  it('sees a change to a look kept in a file of its own', async () => {
    const one = (label: string) => `import { extendTheme, themes } from '${tokensUrl}';
export const steel = {
  theme: extendTheme(themes.clear, { key: 'steel', label: '${label}', color: { light: { 'brand-solid': '#111111' } } }),
  line: 'Three machines down.',
  voice: 'Plain.',
};
`;
    await write('design/looks/steel.ts', one('Steel'));
    await write(
      'design/looks.ts',
      "import { steel } from './looks/steel.ts';\nexport const looks = [steel];\n",
    );
    expect((await loadLooks(root)).map((look) => look.theme.label)).toEqual(['Steel']);
    await write('design/looks/steel.ts', one('Raw steel'));
    expect((await loadLooks(root)).map((look) => look.theme.label)).toEqual(['Raw steel']);
  }, 60_000);

  it('has none without design/looks.ts, or when it does not load', async () => {
    expect(await loadLooks(root)).toEqual([]);
    await write('design/looks.ts', 'throw new Error("broken");');
    expect(await loadLooks(root)).toEqual([]);
  }, 60_000);

  it('gives the card its name, starter, colors and a preview the app turns back into the look', () => {
    const theme = extendTheme(themes.warm, {
      key: 'paper',
      label: 'Paper and ink',
      color: { light: { 'brand-solid': '#c2410c' } },
    });
    const facts = lookFacts({ theme, line: 'Write it down.', voice: 'Quiet.' });
    expect(facts).toMatchObject({
      id: 'paper',
      name: 'Paper and ink',
      base: 'warm',
      line: 'Write it down.',
      voice: 'Quiet.',
      colors: { 'brand-solid': '#c2410c' },
    });
    const { base, change } = JSON.parse(facts.preview);
    expect(base).toBe('warm');
    expect(applyLookChange(themes.warm, change)).toEqual(theme);
  });
});

describe('the study behind them', () => {
  it('counts the products by their pictures’ folders, the skipped ones, and the notes', async () => {
    expect(await readStudy(root)).toBeUndefined();
    await write(
      'design/references.md',
      [
        '# References',
        '',
        '## Pictures',
        '',
        '- `~/refs/jotwell/home-1440.png`: a calm list',
        '- `~/refs/jotwell/home-390.png`: the same on a phone',
        '- [Pennory](/home/me/refs/pennory/home-1440.png)',
        '',
        '## Skipped',
        '',
        '- Notewick: behind a sign-in',
        '- Quillden: robots.txt closes it',
        '',
      ].join('\n'),
    );
    expect(await readStudy(root)).toEqual({
      products: ['jotwell', 'pennory'],
      skipped: 2,
      learned: false,
    });
    await write(
      'design/references.md',
      '## Pictures\n\n- `~/refs/jotwell/home-1440.png`\n\n## What people expect\n\nOne list, fast.\n',
    );
    expect((await readStudy(root))?.learned).toBe(true);
  });
});

describe('the Brand turn’s instructions', () => {
  const brand = (dir: string) => stepContext({ page: 'brand' }, dir);

  it('makes three looks first, for a product with neither looks nor an approved brand', async () => {
    const text = await brand(root);
    expect(text).toContain('Make three looks of this product’s own');
    // The code sample reaches the agent as written, braces and all.
    expect(text).toContain(
      '{ theme: extendTheme(themes.STARTER, { key, label, color, radius, … }), line, voice }',
    );
  });

  it('picks or refines a look once there are looks', async () => {
    await write('design/looks.ts', LOOKS);
    const text = await brand(root);
    expect(text).toContain('The product’s looks are in design/looks.ts');
    expect(text).toContain(
      'import { looks } from "./looks.ts"; export const theme = looks[N].theme;',
    );
    expect(text).not.toContain('Make three looks');
  });

  it('leaves a product with an approved brand and no looks as it is', async () => {
    await write('design/approval.json', '{}');
    const text = await brand(root);
    expect(text).not.toContain('Make three looks');
    expect(text).not.toContain('design/looks.ts');
  });

  it('says nothing about looks on another step', async () => {
    expect(await stepContext({ page: 'plan' }, root)).not.toContain('looks');
  });
});

describe('the design check’s hint on a starter’s brand color', () => {
  it('hints while the theme keeps its starter’s brand color, and not once it has its own', () => {
    const kept = extendTheme(themes.warm, { key: 'notes', label: 'Notes' });
    expect(starterBrand(kept)).toEqual([
      { kind: 'starter', file: 'design/theme.ts', line: 1, base: 'Warm' },
    ]);
    const own = extendTheme(themes.warm, {
      key: 'notes',
      label: 'Notes',
      color: { light: { 'brand-solid': '#c2410c' }, dark: { 'brand-solid': '#fb923c' } },
    });
    expect(starterBrand(own)).toEqual([]);
  });
});
