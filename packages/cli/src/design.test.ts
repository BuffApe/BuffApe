// `ape design`: the check's rules, a planted raw color and an outside component failing it, and a
// token changed changing the hash, with `diff` naming the token and the scenes it reaches.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkStrings } from '@buffcore/i18n';
import { extendTheme, themes } from '@buffcore/tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { check, designCheck } from './commands/design/check.ts';
import { designDiff } from './commands/design/diff.ts';
import { outsideComponents, rawValues } from './commands/design/rules.ts';
import { designState, resolveMode, themeHash } from './commands/design/state.ts';
import { en } from './commands/design/tells.en.ts';
import { es } from './commands/design/tells.es.ts';
import * as tells from './commands/design/tells.ts';

declare module '@buffcore/tokens' {
  interface ThemeTokenNames {
    'radius-card': 'radius';
  }
}

it('includes a product radius in the design fingerprint', () => {
  const theme = (radius: number) =>
    extendTheme(themes.neutral, {
      key: 'cards',
      label: 'Cards',
      radius: { 'radius-card': radius },
    });
  expect(resolveMode(theme(18), 'dark')['radius-card']).toBe('18px');
  expect(themeHash(theme(18))).not.toBe(themeHash(theme(20)));
});

const rules = (text: string) => [...rawValues('a.tsx', text), ...outsideComponents('a.tsx', text)];

describe('the rules', () => {
  it('finds raw colors, fonts and sizes', () => {
    const found = rules(
      [
        "const a = { color: '#1e59cd' };",
        "const b = { border: '1px solid rgba(0, 0, 0, 0.2)' };",
        "const c = { backgroundColor: 'white' };",
        "const d = { fontFamily: 'Inter' };",
        'const e = { fontSize: 16, lineHeight: 1.4 };',
        "const f = { padding: '8px 12px', gap: 4 };",
        'const g = { marginInlineStart: 2 * scale };',
      ].join('\n'),
    );
    expect(found.map((p) => `${p.line} ${p.rule}`)).toEqual([
      '1 color',
      '2 color',
      '2 size',
      '3 color',
      '4 font',
      '5 size',
      '5 size',
      '6 size',
      '6 size',
      '7 size',
    ]);
  });

  it('lets tokens, zero and words through', () => {
    const text = [
      '// a comment may say #fff or fontSize: 16 or <Fancy>',
      "const a = { color: theme.color['brand-solid'], background: 'var(--surface-raised)' };",
      "const b = { padding: 0, gap: theme.space['space-4'], margin: 'auto' };",
      "const c = { border: 'var(--border-width-hairline) solid var(--border-hairline)' };",
      "const d = { fontFamily: theme.font.body, backgroundColor: 'transparent' };",
      "const e = { marginBlockStart: 'calc(var(--space-2) * -1)' };",
      'const f = <Text color="live">Available</Text>;',
    ].join('\n');
    expect(rules(text)).toEqual([]);
  });

  it('still catches raw colors in Text props', () => {
    expect(rules('<Text color="#13375a">Available</Text>')).toMatchObject([{ rule: 'color' }]);
  });

  it('finds components drawn from outside the design system', () => {
    const text = [
      "import { Button } from 'fancy-ui';",
      "import { Text, View } from 'react-native';",
      "import { Card as Box } from '@mui/material';",
      "import { QueryClient } from '@tanstack/react-query';",
      "import { Button as Ok, Page } from '@buffcore/ui';",
      "import { Mine } from '../../design/components/Mine.tsx';",
      'const client = new QueryClient();',
      'export const V = () => <View><Button /><Text>x</Text><Box /><Ok /><Page /><Mine /></View>;',
    ].join('\n');
    const found = outsideComponents('a.tsx', text);
    expect(found.map((p) => p.detail.split(':')[0])).toEqual([
      '<Button> from fancy-ui',
      '<Text> from react-native',
      '<Box> from @mui/material',
    ]);
  });
});

const tokensUrl = import.meta.resolve('@buffcore/tokens');
const configUrl = import.meta.resolve('@buffcore/config');

const theme = (brand: string) => `import { extendTheme, themes } from '${tokensUrl}';
export const theme = extendTheme(themes.neutral, {
  key: 'acme', label: 'Acme',
  color: { light: { 'brand-solid': '${brand}' } },
  tokens: { light: { 'acme-ink': '#111111' }, dark: { 'acme-ink': '#eeeeee' }, contrast: { 'acme-ink': '#000000' } },
});
`;

/** One H2 section of the design contract. */
const prose = (title: string, ...body: string[]) => `## ${title}\n\n${body.join('\n\n')}\n`;

const voiceSection = prose(
  'Voice and tone',
  'We speak like a helpful shopkeeper: short sentences, no jargon and no exclamation marks.',
  'An error says what happened and what to do next, never who is to blame.',
);

const designDoc = [
  prose(
    'Direction',
    'Acme Shop is calm, plain and quick to read.',
    'Every screen looks like the last one, so a shop owner learns the product once.',
  ),
  voiceSection,
  prose(
    'Color',
    'Color tells state apart, never decoration.',
    'The brand color marks the one action a screen is for; surfaces, ink and borders come from the theme tokens.',
  ),
  prose(
    'Type and typography',
    'One family, three sizes and two weights.',
    'Headings name the screen, body text does the work, and small text carries labels and timestamps.',
  ),
  prose(
    'Components',
    'Every control is a component of the design system.',
    'A new one enters with a showcase scene and every state shown before a screen uses it.',
  ),
  prose(
    'Layout and spacing',
    'Space comes from the theme steps.',
    'A screen has one column, a clear title and the main action within reach; wide screens stay close to the content.',
  ),
  prose(
    "Do's and don'ts",
    'Do use tokens for color, type and space. Do show one main action.',
    "Don't invent a color, a size or a one-off component; don't hide the only way out.",
  ),
  prose(
    'Agents reading this',
    'Agents change the design system only in design/, and run ape design check and the prototype snapshot before they commit.',
    'They keep this file true.',
  ),
].join('\n');

/** A valid manifest; its id is the product's package name. */
const manifest = (id: string) =>
  `${JSON.stringify(
    {
      schemaVersion: 'buffcore-design-system/v1',
      id,
      name: 'Acme Shop',
      category: 'retail',
      description: 'A calm shop for small makers.',
      source: { type: 'original', origin: 'Acme' },
      files: { design: 'DESIGN.md', theme: 'theme.ts' },
    },
    null,
    2,
  )}\n`;

const files: Record<string, string> = {
  'package.json': `${JSON.stringify({ name: 'acme-shop', private: true }, null, 2)}\n`,
  'design/DESIGN.md': designDoc,
  'design/manifest.json': manifest('acme-shop'),
  'design/theme.ts': theme('#1e59cd'),
  'design/components/Card.tsx': `import { Text } from '@buffcore/ui';
import { StyleSheet } from 'react-native-unistyles';
export const Card = () => <Text style={styles.ink}>card</Text>;
const styles = StyleSheet.create((theme) => ({ ink: { color: theme.tokens['acme-ink'] } }));
`,
  'design/components/Card.showcase.tsx': `import { Card } from './Card.tsx';
export const CardShowcase = () => <Card />;
`,
  'design/showcase.ts': `export const showcase = [
  { key: 'design-card', title: 'Card', surface: 'app', view: 'CardShowcase', props: {} },
];
`,
  'apps/app/src/i18n/en.ts': 'export default {};\n',
  'apps/app/src/screens/HomeView.tsx': `import { Page } from '@buffcore/ui';
export const HomeView = () => <Page />;
`,
  'apps/app/src/prototype/views.ts': `export { HomeView } from '../screens/HomeView.tsx';
export { CardShowcase } from '../../../../design/components/Card.showcase.tsx';
`,
  'prototype/scenes.ts': `import { defineScenes } from '${configUrl}';
import { showcase } from '../design/showcase.ts';
export default defineScenes({
  scenes: [{ key: 'home', title: 'Home', surface: 'app', view: 'HomeView', props: {} }, ...showcase],
});
`,
};

const screen = 'apps/app/src/screens/HomeView.tsx';
const view = (...children: string[]) =>
  `export const HomeView = () => <View>\n${children.join('\n')}\n</View>;`;
const heading = '<View><Icon name="star" /><Text variant="heading-2">Title</Text></View>';
const mono = (...labels: string[]) => view(...labels.map((label) => `<Text mono>${label}</Text>`));
const list = (children: string) => `{items.map((item) => <Row>{item.name}${children}</Row>)}`;
const card = '<Panel><View><NoteCard /></View></Panel>';
const tintedRow = (token: string) => `<Row style={{ backgroundColor: theme.color['${token}'] }} />`;
const narrow =
  'export const HomeView = () => <View style={styles.content} />;\nconst styles = { content: { maxWidth: 520 } };';

describe('a product', () => {
  let root: string;
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  };
  const writeContract = async (id = 'acme-shop') => {
    await write('design/DESIGN.md', designDoc);
    await write('design/manifest.json', manifest(id));
  };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ape-design-'));
    for (const [path, text] of Object.entries(files)) await write(path, text);
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('passes the check when the screens keep to the design system', async () => {
    const result = await designCheck(root);
    expect(result.problems).toEqual([]);
    expect(result).toMatchObject({ ok: true, components: ['Card'] });
    expect(result.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.warnings).toEqual([]);
  });

  it('warns, without failing, when a journey names no role', async () => {
    vi.stubEnv('LC_ALL', 'en');
    await write(
      'plan/journeys.md',
      [
        '| # | Journey | Actor | Steps |',
        '|---|---|---|---|',
        '| J1 | **Pay** | member | a → b |',
        '| J2 | Refund |  | a → b |',
      ].join('\n'),
    );
    await write(
      'prototype/journeys.ts',
      "export const J = [{ key: 'pay', role: 'app.role.member' }, { key: 'refund' }];",
    );
    const result = await designCheck(root);
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([
      expect.stringMatching(/^Warning plan\/journeys\.md {2}the journey Refund names no role/),
      expect.stringMatching(/^Warning prototype\/journeys\.ts {2}the journey refund names no role/),
    ]);
    vi.unstubAllEnvs();
  });

  it('warns, without failing, when the contract or one of its sections grows past its size', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const spec = 'The field sits 32 px into a 44 px tap on the inbox screen.\n'.repeat(300);
    await write('design/DESIGN.md', `${designDoc}\n## Components, screen by screen\n\n${spec}`);
    const section = await designCheck(root);
    expect(section.ok).toBe(true);
    expect(section.warnings).toEqual([
      expect.stringMatching(
        /^Warning design\/DESIGN\.md {2}the section "Components, screen by screen" is 17 KB, over about 15 KB: move per-screen specs into design\/screens\.md/,
      ),
    ]);
    const part = (heading: string) => `## ${heading}\n\n${'A rule. '.repeat(1750)}\n`;
    await write('design/DESIGN.md', `${designDoc}\n${['One', 'Two', 'Three'].map(part).join('')}`);
    const whole = await designCheck(root);
    expect(whole.ok).toBe(true);
    expect(whole.warnings).toEqual([
      expect.stringMatching(
        /^Warning design\/DESIGN\.md {2}\d+ KB, over about 40 KB: keep the contract to its rules/,
      ),
    ]);
    vi.unstubAllEnvs();
  });

  describe('design hints', () => {
    beforeEach(async () => {
      await write('buffcore.config.ts', 'export default {};');
      vi.spyOn(process, 'cwd').mockReturnValue(root);
      vi.stubEnv('LC_ALL', 'en');
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    async function output(json = false) {
      const earlier = process.exitCode;
      const stdout = vi.spyOn(console, 'log').mockImplementation(() => {});
      const stderr = vi.spyOn(console, 'error').mockImplementation(() => {});
      const writeJson = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      try {
        process.exitCode = 0;
        await check({ json });
        const text = stdout.mock.calls.flat().join('\n');
        return {
          text,
          hints: text.split('\n').filter((line) => line.trimStart().startsWith('Hint ')),
          stderr: stderr.mock.calls.flat().join('\n'),
          json: json ? JSON.parse(String(writeJson.mock.calls[0]?.[0])) : undefined,
          exit: process.exitCode,
        };
      } finally {
        process.exitCode = earlier;
        writeJson.mockRestore();
        stderr.mockRestore();
        stdout.mockRestore();
      }
    }

    it.each([false, true])(
      'keeps the normal output and exit code for a 60,000-character style key (JSON: %s)',
      async (json) => {
        const normal = await output(json);
        const key = 'k'.repeat(60_000);
        await write(
          screen,
          `export const HomeView = () => <View style={styles.${key}} />;\nconst styles = { ${key}: { maxWidth: 700 } };`,
        );
        expect(await output(json)).toEqual(normal);
        expect(normal).toMatchObject({ exit: 0, hints: [], stderr: '' });
      },
    );

    it('drops all hints after an advisory error and still reports blocking problems', async () => {
      await write(
        screen,
        `${view(heading, heading, heading, heading)}\nconst colors = { color: '#fff' };`,
      );
      const scan = tells.screenTells;
      vi.spyOn(tells, 'screenTells').mockImplementation((file, text) => {
        if (file === 'design/components/Card.tsx') throw new Error('advisory scan failed');
        return scan(file, text);
      });
      expect(await output(true)).toMatchObject({
        exit: 1,
        stderr: '',
        json: { ok: false, problems: [{ rule: 'color', file: screen }] },
      });
    });

    it('keeps monospace CLI commands quiet', async () => {
      await write(
        screen,
        mono('ape design check', 'ape manifest', 'ape prototype snapshot', 'ape i18n check'),
      );
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
    });

    it.each([
      {
        name: 'icons before every title',
        hit: view(heading, heading, heading, heading),
        quiet: view(heading, heading, heading, heading, '<Text role="heading">Plain</Text>'),
        location: `${screen}:2`,
        fix: 'Let some titles stand without an icon.',
      },
      {
        name: 'mono in prose',
        hit: mono('Account settings', 'Welcome back', 'Your recent activity', 'More information'),
        quiet: mono(
          'Account settings',
          '€1,230.80',
          '14:05 UTC',
          '24 kg',
          'ID: ORD-42',
          'git status',
        ),
        location: `${screen}:2`,
        fix: 'Use the body font for prose.',
      },
      {
        name: 'chips in repeated lists',
        hit: view(...Array(3).fill(list('<Chip>{item.status}</Chip>'))),
        quiet: view(
          list('<Chip>{item.status}</Chip>'),
          ...Array(3).fill(list('{item.isNew && <Badge>New</Badge>}')),
        ),
        location: `${screen}:2`,
        fix: 'Show chips only where they add information.',
      },
      {
        name: 'nesting cards',
        hit: view(card, card, card),
        quiet: view(card, card, '<Panel /><NoteCard />'),
        location: `${screen}:2`,
        fix: 'Use spacing or a divider inside the outer card.',
      },
      {
        name: 'tinted rows',
        hit: view(tintedRow('brand-tint'), tintedRow('success-tint'), tintedRow('surface-raised')),
        quiet: view(tintedRow('brand-tint'), tintedRow('brand-tint'), tintedRow('surface-raised')),
        location: `${screen}:2`,
        fix: 'Give rows a shared background.',
      },
      {
        name: 'a narrow screen root',
        hit: `const items = useState<Item>();\n${narrow}`,
        quiet: `const layout = width >= 768 ? 'wide' : 'compact';\n${narrow.replace('style={styles.content}', 'style={styles.content} layout={layout}')}`,
        location: `${screen}:2`,
        fix: 'Give wide screens their own layout.',
      },
    ])('advises on $name without affecting the check', async ({ hit, quiet, location, fix }) => {
      await write(screen, hit);
      const found = await output();
      expect(found.exit).toBe(0);
      expect(found.hints).toHaveLength(1);
      expect(found.hints[0]).toContain(location);
      expect(found.hints[0]).toContain(fix);

      await write(screen, quiet);
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
    });

    it('advises on a list that repeats the same literal badge', async () => {
      await write(screen, view(list('<Badge>New</Badge>')));
      expect(await output()).toMatchObject({
        hints: [expect.stringContaining(`${screen}:2`)],
        exit: 0,
      });
    });

    it('notes a reference picture design/references.md names that is not there', async () => {
      await write('refs/home-1440.png', 'picture fixture');
      await write(
        'design/references.md',
        '# References\n\n- `refs/home-1440.png` (a calm home)\n- [phone](refs/gone-390.png)\n' +
          '- [web](https://example.com/shot.png)\n- `\\\\host\\share\\shot.png`\n',
      );
      // Web addresses and network shares are never looked up.
      expect(await output()).toMatchObject({
        hints: [expect.stringMatching(/design\/references\.md:4 .*refs\/gone-390\.png/)],
        exit: 0,
      });
      await rm(join(root, 'design/references.md'));
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
    });

    it('advises on a font named by the theme until a product file loads it', async () => {
      await write(
        'design/theme.ts',
        theme('#1e59cd').replace(
          "  key: 'acme'",
          "  font: { display: ['Acme Sans', 'sans-serif'] },\n  key: 'acme'",
        ),
      );
      expect(await output()).toMatchObject({
        hints: [expect.stringContaining('design/theme.ts:3')],
        exit: 0,
      });
      await write(
        'apps/app/src/fonts.ts',
        "export const fonts = { 'Acme Sans': require('../assets/fonts/ChosenFace.ttf') };",
      );
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
      await rm(join(root, 'apps/app/src/fonts.ts'));
      await write(
        'apps/app/src/styles/fonts.css',
        "@font-face { font-family: Acme Sans; src: url('./chosen.woff2'); }",
      );
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
      await rm(join(root, 'apps/app/src/styles/fonts.css'));
      await write('apps/app/assets/fonts/AcmeSans-Regular.ttf', 'bundled font fixture');
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
      await rm(join(root, 'apps/app/assets/fonts/AcmeSans-Regular.ttf'));
      // The console loads design/fonts/ by the file's name: a variable file counts too.
      // Another family's file that starts with the name is not "Acme Sans".
      await write('design/fonts/AcmeSansMono-Bold.woff2', 'design system font fixture');
      expect(await output()).toMatchObject({
        hints: [expect.stringContaining('design/theme.ts:3')],
        exit: 0,
      });
      await write('design/fonts/AcmeSansVariable.woff2', 'design system font fixture');
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
    });

    it('checks a design component showcase and skips commented markup', async () => {
      const showcase = 'design/components/Card.showcase.tsx';
      await write(showcase, `/* ${view(heading, heading, heading, heading)} */\n<Card />;`);
      expect(await output()).toMatchObject({ hints: [], exit: 0 });
      await write(showcase, view(heading, heading, heading, heading));
      expect(await output()).toMatchObject({
        hints: [expect.stringContaining(`${showcase}:2`)],
        exit: 0,
      });
    });

    it('prints three hints and the remaining count for eight hits of one kind', async () => {
      for (let i = 1; i <= 8; i++)
        await write(
          screen.replace('HomeView', `View${i}`),
          view(heading, heading, heading, heading),
        );
      const { hints, exit } = await output();
      expect(hints).toHaveLength(3);
      expect(hints[2]).toContain('and 5 more');
      expect(exit).toBe(0);
    });

    it('keeps the full hint output to fifteen lines while representing each tell', async () => {
      const repeated = [
        heading,
        heading,
        heading,
        heading,
        ...Array(3).fill(card),
        list('<Badge>New</Badge>'),
        tintedRow('brand-tint'),
        tintedRow('info-tint'),
        tintedRow('surface-raised'),
        ...['Settings', 'Recent activity', 'Welcome back', 'More details'].map(
          (label) => `<Text mono>${label}</Text>`,
        ),
      ];
      for (let i = 0; i < 4; i++)
        await write(
          screen.replace('HomeView', `View${i}`),
          view(...repeated).replace('<View>', '<View style={{ maxWidth: 500 }}>'),
        );
      const { hints } = await output();
      expect(hints).toHaveLength(15);
      expect(hints.filter((line) => line.includes('more'))).toHaveLength(6);
    });

    it('prints Spanish advice to stderr in JSON mode and preserves the result and exit codes', async () => {
      vi.stubEnv('LC_ALL', 'es');
      await write(screen, view(heading, heading, heading, heading));
      const result = await output(true);
      expect(result.stderr).toContain(`Sugerencia ${screen}:2`);
      expect(result.json).toEqual(await designCheck(root));
      expect(result.json).toMatchObject({ ok: true, problems: [] });
      expect(result.exit).toBe(0);

      await write(
        screen,
        `${view(heading, heading, heading, heading)}\nconst color = { color: '#fff' };`,
      );
      const failing = await output(true);
      expect(failing.stderr).toContain('Sugerencia');
      expect(failing.json).toMatchObject({ ok: false, problems: [{ rule: 'color' }] });
      expect(failing.exit).toBe(1);
    });
  });

  it('fails on a planted raw color, an outside component and a component with no showcase', async () => {
    await write(
      'apps/app/src/screens/HomeView.tsx',
      `import { Fancy } from 'fancy-ui';
export const HomeView = () => <Fancy style={{ color: '#ff0000' }} />;
`,
    );
    await write('design/components/Badge.tsx', 'export const Badge = () => null;\n');
    const result = await designCheck(root);
    expect(result.ok).toBe(false);
    expect(result.problems.map((p) => `${p.rule} ${p.file}`)).toEqual([
      'color apps/app/src/screens/HomeView.tsx',
      'component apps/app/src/screens/HomeView.tsx',
      'showcase design/components/Badge.tsx',
    ]);
  });

  it('changes the hash with one token, and diff names the token and its scenes', async () => {
    const before = await designState(root);
    await write('prototype/snapshots/aaa1111/report.json', '{ "createdAt": "2026-10-22" }\n');
    await write('prototype/snapshots/aaa1111/design.json', JSON.stringify(before));
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');

    await write('design/theme.ts', theme('#1e59cd').replace("'#111111'", "'#222222'"));
    const after = await designState(root);
    expect(after?.hash).not.toBe(before?.hash);

    const diff = await designDiff(root, 'HEAD');
    expect(diff.tokens).toEqual([
      { theme: 'acme', mode: 'light', token: 'acme-ink', from: '#111111', to: '#222222' },
    ]);
    expect(diff.components).toEqual([]);
    expect(diff.scenes).toEqual([{ key: 'design-card', title: 'Card', because: ['acme-ink'] }]);
  });

  it("reaches every scene with a token BuffCore's components read, and names changed components", async () => {
    await write('prototype/snapshots/aaa1111/report.json', '{ "createdAt": "2026-10-22" }\n');
    await write('prototype/snapshots/aaa1111/design.json', JSON.stringify(await designState(root)));
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');

    await write('design/theme.ts', theme('#123456'));
    await write('design/components/Card.tsx', `${files['design/components/Card.tsx']}// changed\n`);
    const diff = await designDiff(root, 'HEAD');
    expect(diff.tokens.map((t) => t.token)).toEqual(['brand-solid']);
    expect(diff.components).toEqual([{ file: 'design/components/Card.tsx', change: 'changed' }]);
    expect(diff.scenes.map((s) => `${s.key}: ${s.because.join(', ')}`)).toEqual([
      'home: brand-solid',
      'design-card: brand-solid, design/components/Card.tsx',
    ]);
  });

  describe('the design contract', () => {
    const contractProblems = async (rule: 'design' | 'manifest') =>
      (await designCheck(root)).problems.filter((p) => p.rule === rule);

    it('passes a written contract', async () => {
      await writeContract();
      const result = await designCheck(root);
      expect(result.problems).toEqual([]);
    });

    it('fails a missing DESIGN.md and still runs the code rules', async () => {
      await rm(join(root, 'design/DESIGN.md'));
      await write(
        'apps/app/src/screens/HomeView.tsx',
        `const ink = { color: '#ff0000' };\nexport const HomeView = () => null;\n`,
      );
      const result = await designCheck(root);
      const design = result.problems.filter((p) => p.rule === 'design');
      expect(design).toHaveLength(1);
      expect(design[0]?.file).toBe('design/DESIGN.md');
      expect(design[0]?.detail).toContain('design/DESIGN.md');
      expect(result.problems.some((p) => p.rule === 'color')).toBe(true);
    });

    it('fails a missing topic and an empty topic', async () => {
      await write(
        'design/DESIGN.md',
        designDoc.replace(voiceSection, prose('Character', 'We are plain and warm.')),
      );
      const missing = await contractProblems('design');
      expect(missing).toHaveLength(1);
      expect(missing[0]?.detail).toContain('voice');

      await write('design/DESIGN.md', designDoc.replace(voiceSection, '## Voice and tone\n'));
      const empty = await contractProblems('design');
      expect(empty).toHaveLength(1);
      expect(empty[0]?.detail).toMatch(/voice.*40/);
    });

    it('fails a manifest that is missing, broken, a wrong version or another product', async () => {
      await rm(join(root, 'design/manifest.json'));
      expect(await contractProblems('manifest')).toHaveLength(1);

      await write('design/manifest.json', '{ not json');
      expect(await contractProblems('manifest')).toHaveLength(1);

      await write('design/manifest.json', '[]\n');
      expect(await contractProblems('manifest')).toHaveLength(1);

      await write(
        'design/manifest.json',
        manifest('acme-shop').replace('buffcore-design-system/v1', 'v2'),
      );
      const version = await contractProblems('manifest');
      expect(version).toHaveLength(1);
      expect(version[0]?.detail).toContain('buffcore-design-system/v1');

      await write('design/manifest.json', manifest('other-shop'));
      const changed = await contractProblems('manifest');
      expect(changed).toHaveLength(1);
      expect(changed[0]?.detail).toContain('other-shop');
      expect(changed[0]?.detail).toContain('acme-shop');
    });

    it('fails a manifest whose declared file is gone, or whose files field is wrong', async () => {
      await write(
        'design/manifest.json',
        manifest('acme-shop').replace('"theme": "theme.ts"', '"theme": "tokens.ts"'),
      );
      const wrong = await contractProblems('manifest');
      expect(wrong).toHaveLength(1);
      expect(wrong[0]?.detail).toContain('files');

      await writeContract();
      await rm(join(root, 'design/DESIGN.md'));
      const declared = await contractProblems('manifest');
      expect(declared).toHaveLength(1);
      expect(declared[0]?.detail).toContain('DESIGN.md');
    });

    it('says so when package.json has no name', async () => {
      await rm(join(root, 'package.json'));
      const missing = await contractProblems('manifest');
      expect(missing).toHaveLength(1);
      expect(missing[0]?.detail).toContain('package.json has no name');

      await write('package.json', '{ "private": true }\n');
      const unnamed = await contractProblems('manifest');
      expect(unnamed).toHaveLength(1);
      expect(unnamed[0]?.detail).toContain('package.json has no name');
    });

    it('lists the contract and keeps the hash when only its prose changes', async () => {
      const before = await designCheck(root);
      expect(before.files).toEqual(
        expect.arrayContaining(['design/DESIGN.md', 'design/manifest.json']),
      );
      await write('design/DESIGN.md', designDoc.replace('calm', 'quiet'));
      const after = await designCheck(root);
      expect(after.hash).toBe(before.hash);
      expect(after.ok).toBe(true);
    });
  });
});

it('has matching English and Spanish hint catalogs', () => {
  expect(checkStrings({ en, es }, ['en', 'es']).problems).toEqual([]);
});
