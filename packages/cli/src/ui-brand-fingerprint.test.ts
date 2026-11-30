import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { themes } from '@buffcore/tokens';
import { afterAll, expect, it, vi } from 'vitest';
import { loadTheme } from './commands/design/sources.ts';
import { designState, themeHash } from './commands/design/state.ts';
import { loadScenes } from './commands/prototype/snapshot-command.ts';
import {
  brandFingerprint,
  brandHolds,
  readBrandApproval,
  signBrand,
} from './commands/ui/brand-approval.ts';
import { brandApproval } from './commands/ui/loop-approve.ts';
import { readPlan } from './commands/ui/plan-files.ts';
import type { Runner } from './commands/ui/runner.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { writeBrand } from './test/brand-fixture.ts';

const children = vi.hoisted(() => ({ count: 0 }));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const { promisify } = await import('node:util');
  const execFile = vi.fn(actual.execFile);
  const descriptor = Object.getOwnPropertyDescriptor(actual.execFile, promisify.custom);
  if (descriptor)
    Object.defineProperty(execFile, promisify.custom, {
      ...descriptor,
      value: (...args: unknown[]) => {
        if (args[0] === process.execPath) children.count++;
        return Reflect.apply(descriptor.value, actual.execFile, args);
      },
    });
  return { ...actual, execFile };
});

const sandbox = resolve('.ape/fu23-brand');
mkdirSync(sandbox, { recursive: true });
const by = 'person@example.test';
function fixture() {
  const root = mkdtempSync(join(sandbox, 'product-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe', encoding: 'utf8' }).trim();
  git('init', '-qb', 'main');
  git('config', 'user.email', by);
  git('config', 'user.name', 'Person');
  git('-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'fixture');
  writeBrand(root);
  const poll = studioState(
    root,
    {
      product: 'Product',
      stack: new Stack(root, { app: '', admin: '', api: '' }),
      runner: { all: () => ({}) } as Runner,
      plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    },
    async () => [],
  );
  return { root, poll, commit: git('rev-parse', 'HEAD') };
}
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

it('gives the same resolved product theme the same fingerprint across roots and reads', async () => {
  const first = fixture();
  const second = fixture();
  const fingerprint = await brandFingerprint(first.root, 'neutral');
  expect(await brandFingerprint(first.root, 'neutral')).toBe(fingerprint);
  expect(await brandFingerprint(second.root, 'neutral')).toBe(fingerprint);
});

it.each(['neutral', 'soft'] as const)(
  'serves a re-exported custom theme using its resolved %s base',
  async (base) => {
    const { root, poll, commit } = fixture();
    const theme = {
      ...structuredClone(themes[base]),
      key: 'terracotta',
      label: 'Terracotta',
      extends: base,
    };
    theme.color.light['brand-solid'] = '#923e2b';
    writeFileSync(
      join(root, 'design/brand.ts'),
      `export const theme = ${JSON.stringify(theme)};\n`,
    );
    writeFileSync(join(root, 'design/theme.ts'), "export { theme } from './brand.ts';\n");
    const signed = await signBrand(root, base, by, commit);
    expect(await brandHolds(root)).toBe(true);
    expect((await poll()).plan).toMatchObject({
      brand: signed,
      theme: base,
      themeColors: { 'brand-solid': '#923e2b' },
      themeFingerprint: signed.signatures[0]?.fingerprint,
    });
    const before = children.count;
    await Promise.all([poll(), poll(), brandHolds(root)]);
    expect(children.count).toBe(before);
  },
);

it.each(['extensionless', 'tsx'])(
  'loads a %s TypeScript palette with the CLI loader and refreshes it',
  async (kind) => {
    const { root, poll, commit } = fixture();
    const file = join(root, `design/palette.${kind === 'tsx' ? 'tsx' : 'ts'}`);
    const specifier = kind === 'tsx' ? './palette.tsx' : './palette';
    writeFileSync(file, "export const brand: string = '#a64b36';\n");
    writeFileSync(
      join(root, 'design/theme.ts'),
      `import { brand } from '${specifier}';\n${readFileSync(join(root, 'design/theme.ts'), 'utf8')}\ntheme.color.light['brand-solid'] = brand;\n`,
    );
    const signed = await signBrand(root, 'neutral', by, commit);
    expect((await loadTheme(root)).color.light['brand-solid']).toBe('#a64b36');
    expect((await poll()).plan?.brand).toEqual(signed);
    writeFileSync(file, "export const brand: string = '#923e2b';\n");
    expect((await loadTheme(root)).color.light['brand-solid']).toBe('#923e2b');
    expect((await poll()).plan).toMatchObject({
      brand: null,
      themeColors: { 'brand-solid': '#923e2b' },
    });
    expect(await brandHolds(root)).toBe(false);
  },
);

function palette(root: string) {
  const file = join(root, 'design/theme.ts');
  writeFileSync(
    file,
    `import { brand } from './palette.ts';\n${readFileSync(file, 'utf8')}\ntheme.color.light['brand-solid'] = brand;\n`,
  );
  writeFileSync(join(root, 'design/palette.ts'), "export const brand = '#a64b36';\n");
}

it('voids approval and updates the card and preview after a palette-only edit without restarting', async () => {
  const { root, poll, commit } = fixture();
  palette(root);
  const signed = await signBrand(root, 'neutral', by, commit);
  const before = await brandFingerprint(root, 'neutral');
  expect(await brandHolds(root)).toBe(true);
  expect((await poll()).plan?.themeColors?.['brand-solid']).toBe('#a64b36');
  const preview = await designState(root);
  const file = join(root, 'design/palette.ts');
  const earlier = statSync(file);
  writeFileSync(file, "export const brand = '#923e2b';\n");
  utimesSync(file, earlier.atime, earlier.mtime);
  expect(await brandFingerprint(root, 'neutral')).not.toBe(before);
  expect(await brandHolds(root)).toBe(false);
  expect((await poll()).plan).toMatchObject({
    brand: null,
    brandChanged: true,
    themeColors: { 'brand-solid': '#923e2b' },
  });
  const current = await designState(root);
  expect(current?.hash).not.toBe(preview?.hash);
  expect(current?.tokens.neutral?.light?.['brand-solid']).toBe('#923e2b');
  expect(readBrandApproval(root)).toEqual(signed);
});

it('keeps an unchanged source graph’s fingerprint and the preview’s cached theme stable', async () => {
  const { root } = fixture();
  palette(root);
  const theme = await loadTheme(root);
  const fingerprint = await brandFingerprint(root, 'neutral');
  expect(await loadTheme(root)).toBe(theme);
  expect(await brandFingerprint(root, 'neutral')).toBe(fingerprint);
});

it.each(['re-export', 'dynamic', 'json', 'commonjs'] as const)(
  'refreshes the colors and fingerprint of a transitive local %s palette',
  async (kind) => {
    const { root } = fixture();
    palette(root);
    const extension =
      kind === 're-export' || kind === 'dynamic' ? 'ts' : kind === 'json' ? 'json' : 'cjs';
    const source =
      kind === 're-export'
        ? "export { brand } from './ramp.ts';\n"
        : kind === 'dynamic'
          ? "const { brand } = await import('./ramp.ts');\nexport { brand };\n"
          : `import ramp from './ramp.${extension}'${kind === 'json' ? " with { type: 'json' }" : ''};\nexport const brand = ramp.brand;\n`;
    const ramp = (brand: string) =>
      kind === 'json'
        ? JSON.stringify({ brand })
        : kind.startsWith('commonjs')
          ? `module.exports = { brand: '${brand}' };\n`
          : `export const brand = '${brand}';\n`;
    writeFileSync(join(root, 'design/palette.ts'), source);
    const file = join(root, `design/ramp.${extension}`);
    writeFileSync(file, ramp('#a64b36'));
    const before = await brandFingerprint(root, 'neutral');
    writeFileSync(file, ramp('#923e2b'));
    expect(await brandFingerprint(root, 'neutral')).not.toBe(before);
    expect((await loadTheme(root)).color.light['brand-solid']).toBe('#923e2b');
  },
);

it('scans type-only edges and cycles without executing them or following commented imports', async () => {
  const { root } = fixture();
  const file = join(root, 'design/theme.ts');
  writeFileSync(
    file,
    `import type { Palette } from './types.ts';\nexport type { Alias } from './nested.ts';\n${readFileSync(file, 'utf8')}
// import absent from './missing.ts';
/* export * from './also-missing.ts'; */
const prose = "import absent from './quoted-missing.ts'";
`,
  );
  writeFileSync(
    join(root, 'design/types.ts'),
    "export type Palette = string;\nthrow new Error('must not execute');\n",
  );
  writeFileSync(
    join(root, 'design/nested.ts'),
    "export type { Palette as Alias } from './types.ts';\nexport type { theme } from './theme.ts';\n",
  );
  // Supply the already resolved theme; source traversal must never import the type-only graph.
  const resolved = vi
    .spyOn(await import('./commands/design/sources.ts'), 'loadTheme')
    .mockResolvedValue(themes.neutral);
  try {
    const before = await brandFingerprint(root, 'neutral');
    writeFileSync(
      join(root, 'design/types.ts'),
      "export type Palette = number;\nthrow new Error('must not execute');\n",
    );
    expect(await brandFingerprint(root, 'neutral')).not.toBe(before);
  } finally {
    resolved.mockRestore();
  }
});

it('does not watch source edits to relative imports outside design/', async () => {
  const { root } = fixture();
  palette(root);
  writeFileSync(join(root, 'design/palette.ts'), "export { brand } from '../outside.ts';\n");
  const file = join(root, 'outside.ts');
  writeFileSync(file, "export const brand = '#a64b36';\n");
  const before = await brandFingerprint(root, 'neutral');
  writeFileSync(file, "export const brand = '#923e2b';\n");
  expect(await brandFingerprint(root, 'neutral')).toBe(before);
  expect((await loadTheme(root)).color.light['brand-solid']).toBe('#a64b36');
});

it('does not follow CommonJS require edges in the import/export-only source scan', async () => {
  const { root } = fixture();
  palette(root);
  writeFileSync(
    join(root, 'design/palette.ts'),
    "import ramp from './ramp.cjs';\nexport const brand = ramp.brand;\n",
  );
  writeFileSync(join(root, 'design/ramp.cjs'), "module.exports = require('./leaf.cjs');\n");
  const file = join(root, 'design/leaf.cjs');
  writeFileSync(file, "module.exports = { brand: '#a64b36' };\n");
  const before = await brandFingerprint(root, 'neutral');
  writeFileSync(file, "module.exports = { brand: '#923e2b' };\n");
  expect(await brandFingerprint(root, 'neutral')).toBe(before);
});

it('tracks a new local import after edits are reverted', async () => {
  const { root } = fixture();
  palette(root);
  const file = join(root, 'design/palette.ts');
  const original = readFileSync(file, 'utf8');
  const before = await brandFingerprint(root, 'neutral');
  writeFileSync(file, "export const brand = '#923e2b';\n");
  expect(await brandFingerprint(root, 'neutral')).not.toBe(before);
  writeFileSync(file, original);
  expect(await brandFingerprint(root, 'neutral')).toBe(before);
  writeFileSync(file, "export { brand } from './leaf.ts';\n");
  writeFileSync(join(root, 'design/leaf.ts'), "export const brand = '#923e2b';\n");
  const changed = await brandFingerprint(root, 'neutral');
  writeFileSync(join(root, 'design/leaf.ts'), "export const brand = '#803520';\n");
  expect(await brandFingerprint(root, 'neutral')).not.toBe(changed);
  writeFileSync(file, original);
  rmSync(join(root, 'design/leaf.ts'));
  expect(await brandFingerprint(root, 'neutral')).toBe(before);
});

it('resolves package values again when the local palette source changes', async () => {
  const { root } = fixture();
  palette(root);
  writeFileSync(
    join(root, 'design/theme.ts'),
    `import { themes } from '@buffcore/tokens';
import { brand } from './palette.ts';
export const theme = { ...themes.neutral, color: { ...themes.neutral.color, light: { ...themes.neutral.color.light, 'brand-solid': brand } } };
`,
  );
  const before = await loadTheme(root);
  writeFileSync(join(root, 'design/palette.ts'), "export const brand = '#923e2b';\n");
  const after = await loadTheme(root);
  expect(after.color.light['brand-solid']).toBe('#923e2b');
  expect(after).not.toBe(before);
  expect(after.font).toEqual(before.font);
});

it('spawns exactly one theme child per source change across repeated and concurrent polls', async () => {
  const { root, poll, commit } = fixture();
  palette(root);
  const before = children.count;
  const states = await Promise.all([poll(), poll(), poll()]);
  await signBrand(root, 'neutral', by, commit);
  await Promise.all([poll(), brandHolds(root), poll()]);
  expect(children.count - before).toBe(1);
  expect(states[0]?.plan?.themeFingerprint).toBe(await brandFingerprint(root, 'neutral'));
  writeFileSync(join(root, 'design/palette.ts'), "export const brand = '#923e2b';\n");
  const updated = await Promise.all([poll(), poll(), poll()]);
  await Promise.all([poll(), brandHolds(root)]);
  expect(children.count - before).toBe(2);
  expect(updated[0]?.plan?.themeColors?.['brand-solid']).toBe('#923e2b');
  expect(updated[0]?.plan?.themeFingerprint).toBe(await brandFingerprint(root, 'neutral'));
});

it('throws on a failed child and never serves the earlier colors as current', async () => {
  const { root, poll } = fixture();
  palette(root);
  expect((await poll()).plan?.themeColors?.['brand-solid']).toBe('#a64b36');
  writeFileSync(join(root, 'design/palette.ts'), 'export const brand = ;\n');
  await expect(loadTheme(root)).rejects.toThrow();
  const state = await poll();
  expect(state.plan?.themeColors).toBeUndefined();
  expect(state.plan?.themeFingerprint).toBeUndefined();
});

it.each([false, true])(
  'refuses the card’s stale fingerprint without changing approval bytes (existing=%s)',
  async (existing) => {
    const { root, poll, commit } = fixture();
    palette(root);
    const shown = (await poll()).plan?.themeFingerprint;
    if (!shown) throw new Error('missing fingerprint');
    if (existing) await signBrand(root, 'neutral', by, commit);
    const file = join(root, 'design/approval.json');
    const before = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
    writeFileSync(join(root, 'design/palette.ts'), "export const brand = '#923e2b';\n");
    const result = await brandApproval(root, 'neutral', by, undefined, undefined, shown);
    expect(result).toMatchObject({
      status: 409,
      body: { reason: 'brand-stale', error: 'The colors changed. Look again, then approve.' },
    });
    expect(existsSync(file) ? readFileSync(file, 'utf8') : undefined).toBe(before);
  },
);

it('checks the displayed fingerprint again in the signer after the earlier request check', async () => {
  const { root, poll } = fixture();
  palette(root);
  const shown = (await poll()).plan?.themeFingerprint;
  const actual = brandFingerprint;
  const check = vi
    .spyOn(await import('./commands/ui/brand-approval.ts'), 'brandFingerprint')
    .mockImplementationOnce(async (...args) => {
      const fingerprint = await actual(...args);
      writeFileSync(join(root, 'design/palette.ts'), "export const brand = '#923e2b';\n");
      return fingerprint;
    });
  try {
    expect(await brandApproval(root, 'neutral', by, undefined, undefined, shown)).toMatchObject({
      status: 409,
      body: { reason: 'brand-stale' },
    });
    expect(existsSync(join(root, 'design/approval.json'))).toBe(false);
  } finally {
    check.mockRestore();
  }
});

it('binds the state fingerprint to the colors from the same resolved load', async () => {
  const { root, poll } = fixture();
  palette(root);
  const before = await brandFingerprint(root, 'neutral');
  const actual = loadTheme;
  const resolve = vi
    .spyOn(await import('./commands/design/sources.ts'), 'loadTheme')
    .mockImplementationOnce(async (...args) => {
      const theme = await actual(...args);
      writeFileSync(join(root, 'design/palette.ts'), "export const brand = '#923e2b';\n");
      return theme;
    });
  try {
    const state = await poll();
    expect(state.plan?.themeColors?.['brand-solid']).toBe('#a64b36');
    expect(state.plan?.themeFingerprint).toBe(before);
    expect(
      await brandApproval(root, 'neutral', by, undefined, undefined, state.plan?.themeFingerprint),
    ).toMatchObject({ status: 409, body: { reason: 'brand-stale' } });
    expect(existsSync(join(root, 'design/approval.json'))).toBe(false);
  } finally {
    resolve.mockRestore();
  }
});

it('loads the current product colors for a prototype whose scene module is already cached', async () => {
  const { root } = fixture();
  palette(root);
  mkdirSync(join(root, 'prototype'));
  writeFileSync(
    join(root, 'prototype/scenes.ts'),
    "import { theme } from '../design/theme.ts';\nexport default { scenes: [], theme };\n",
  );
  expect((await loadScenes(root)).theme?.color.light['brand-solid']).toBe('#a64b36');
  writeFileSync(join(root, 'design/palette.ts'), "export const brand = '#923e2b';\n");
  expect((await loadScenes(root)).theme?.color.light['brand-solid']).toBe('#923e2b');
});

it.each(['light', 'dark'] as const)(
  'fingerprints a custom ramp in %s, keeping the base name',
  async (mode) => {
    const { root } = fixture();
    const before = await brandFingerprint(root, 'neutral');
    const theme = structuredClone(themes.neutral);
    theme.color[mode]['brand-solid'] = '#a64b36';
    writeBrand(root, 'neutral', theme);
    const after = await brandFingerprint(root, 'neutral');
    expect(after).not.toBe(before);
    expect(after).toMatch(/^neutral:[a-f0-9]{64}$/);
  },
);

it('fingerprints DESIGN.md text and normalizes its line endings', async () => {
  const { root } = fixture();
  const before = await brandFingerprint(root, 'neutral');
  const file = join(root, 'design/DESIGN.md');
  writeFileSync(file, '# Product brand\nTerracotta, warm and direct.\n');
  const after = await brandFingerprint(root, 'neutral');
  expect(after).not.toBe(before);
  writeFileSync(file, '# Product brand\r\nTerracotta, warm and direct.\r\n');
  expect(await brandFingerprint(root, 'neutral')).toBe(after);
});

it.each(['theme', 'words'])(
  'reopens approval and studio polls after the %s changes',
  async (artifact) => {
    const { root, poll, commit } = fixture();
    const original = await signBrand(root, 'neutral', by, commit);
    expect(await brandHolds(root)).toBe(true);
    expect((await poll()).plan?.brand).toEqual(original);
    expect((await readPlan(root)).brand).toEqual(original);
    if (artifact === 'theme') {
      const theme = structuredClone(themes.neutral);
      theme.color.light['brand-solid'] = '#a64b36';
      writeBrand(root, 'neutral', theme);
    } else writeFileSync(join(root, 'design/DESIGN.md'), 'A warmer voice.\n');
    expect(await brandHolds(root)).toBe(false);
    expect((await poll()).plan?.brand).toBeNull();
    expect(await readPlan(root)).toMatchObject({ brand: null, brandChanged: true });
    const result = await brandApproval(root, 'neutral', by);
    expect(result.status).toBe(201);
    expect(readBrandApproval(root)?.signatures[0]?.fingerprint).not.toBe(
      original.signatures[0]?.fingerprint,
    );
    expect(await brandHolds(root)).toBe(true);
    expect((await readPlan(root)).brandChanged).toBeUndefined();
  },
);

it('refuses old preset-only approvals and permits a new signature', async () => {
  const { root, poll, commit } = fixture();
  writeFileSync(
    join(root, 'design/approval.json'),
    JSON.stringify({
      kind: 'brand',
      signatures: [
        {
          by,
          commit,
          at: new Date().toISOString(),
          fingerprint: `neutral:${themeHash(themes.neutral)}`,
        },
      ],
    }),
  );
  expect(await brandHolds(root)).toBe(false);
  expect((await poll()).plan?.brand).toBeNull();
  expect(await readPlan(root)).toMatchObject({ brand: null, brandChanged: true });
  expect((await brandApproval(root, 'neutral', by)).status).toBe(201);
  expect(await brandHolds(root)).toBe(true);
});

it('serves the product semantic colors, including its resolved token overrides', async () => {
  const { root } = fixture();
  const theme = structuredClone(themes.neutral);
  theme.color.light['brand-solid'] = '#a64b36';
  theme.tokens = {
    light: { ...theme.tokens?.light, 'brand-solid': '#923e2b' },
    dark: theme.tokens?.dark ?? {},
    contrast: theme.tokens?.contrast ?? {},
  };
  writeBrand(root, 'neutral', theme);
  expect((await readPlan(root)).themeColors).toEqual({
    'brand-solid': '#923e2b',
    'brand-tint': theme.color.light['brand-tint'],
    'surface-page': theme.color.light['surface-page'],
    'text-strong': theme.color.light['text-strong'],
  });
});

it('fails closed when the product theme or design text cannot be read', async () => {
  const { root, commit } = fixture();
  await signBrand(root, 'neutral', by, commit);
  rmSync(join(root, 'design/DESIGN.md'));
  expect(await brandHolds(root)).toBe(false);
  await expect(brandFingerprint(root, 'neutral')).rejects.toThrow();
});
