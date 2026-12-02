import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PlanFacts } from '@buffcore/contracts/workbench';
import { themes } from '@buffcore/tokens';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { AppUrl } from '../frame/RealApp.tsx';
import { ServedBrand } from './ServedBrand.tsx';

const colors = {
  'brand-solid': '#a64b36',
  'brand-tint': '#f9eee9',
  'surface-page': '#fff9f5',
  'text-strong': '#2e211c',
};

it.each(['en', 'es'] as const)(
  'FU51 shows the applied DESIGN.md direction and voice without offering it again (%s)',
  (locale) => {
    const state = approved();
    if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
    Object.assign(state.plan, {
      themeDirection: 'Warm',
      themeVoice: 'Warm and earthy, like a friend at the pottery table.',
    });
    state.agents.file.level = 'auto';
    state.effectiveLevel = 'auto';
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Warm' })).toBeTruthy();
    expect(screen.getByText(/ · Warm · /)).toBeTruthy();
    expect(screen.getByText(state.plan.themeVoice ?? '')).toBeTruthy();
    expect(screen.queryByText(/good host|buen anfitrión/i)).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^(Change to|Cambiar a): (Warm|Cálido)$/ }),
    ).toBeNull();
    expect(screen.getAllByRole('button', { name: /^(Change to|Cambiar a)/ })).toHaveLength(2);
  },
);

it.each(['en', 'es'] as const)(
  'FU51 excludes the applied direction from unsigned Auto change choices (%s)',
  (locale) => {
    const state = approved();
    if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
    Object.assign(state.plan, { themeDirection: 'Warm' });
    state.plan.brand = null;
    state.plan.brandChanged = true;
    state.agents.file.level = 'auto';
    state.effectiveLevel = 'auto';
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(vi.fn())} onStep={vi.fn()} />
      </LoopLocale>,
    );
    expect(
      screen.queryByRole('button', { name: /^(Change to|Cambiar a): (Warm|Cálido)$/ }),
    ).toBeNull();
    expect(screen.getAllByRole('button', { name: /^(Change to|Cambiar a)/ })).toHaveLength(2);
  },
);

it('FU51 keeps other directions available for a custom applied name', () => {
  const state = approved();
  if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
  Object.assign(state.plan, { themeDirection: 'Pottery table' });
  state.plan.brand = null;
  state.plan.brandChanged = true;
  state.agents.file.level = 'auto';
  state.effectiveLevel = 'auto';
  render(
    <LoopLocale>
      <ServedBrand state={state} actions={studioActions(vi.fn())} onStep={vi.fn()} />
    </LoopLocale>,
  );
  expect(screen.getByRole('button', { name: 'Change to: Warm' })).toHaveProperty('disabled', false);
});
function approved(base: 'neutral' | 'soft' = 'neutral') {
  const state = loopFacts();
  if (!state.plan?.brand?.signatures[0]) throw new Error('missing approval fixture');
  state.plan.theme = base;
  state.plan.themeColors = colors;
  state.plan.brand.signatures[0].fingerprint = `${base}:${'a'.repeat(64)}`;
  return state;
}

async function brandWords(design: string) {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-fu51-card-'));
  try {
    mkdirSync(join(root, 'design'));
    writeFileSync(join(root, 'design/DESIGN.md'), design);
    // Run the real Node reader outside jsdom, whose URL class cannot read the CLI's file assets.
    const reader = pathToFileURL(resolve('../cli/src/commands/ui/plan-files.ts')).href;
    return JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          '--input-type=module',
          '-e',
          `import { readPlan } from ${JSON.stringify(reader)}; process.stdout.write(JSON.stringify(await readPlan(process.argv[1])));`,
          root,
        ],
        { encoding: 'utf8', stdio: 'pipe', windowsHide: true, timeout: 15_000 },
      ),
    ) as PlanFacts;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it.each([
  ['en', '## Direction\n\nWarm\n\nGenerous space, soft surfaces, a human hand.', 'Warm'],
  ['es', '## Dirección\n\n- **Cálido**\n\nEspacios generosos y superficies suaves.', 'Cálido'],
] as const)(
  'FU51 renders only the extracted name and excludes its exact alternative (%s)',
  async (locale, design, name) => {
    const state = approved();
    if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
    const words = await brandWords(design);
    state.plan.themeDirection = words.themeDirection;
    state.agents.file.level = 'auto';
    state.effectiveLevel = 'auto';
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    expect(screen.getByRole('heading', { level: 1, name })).toBeTruthy();
    expect(screen.queryByText(/Generous space|Espacios generosos/)).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^(Change to|Cambiar a): (Warm|Cálido)$/ }),
    ).toBeNull();
    expect(screen.getAllByRole('button', { name: /^(Change to|Cambiar a)/ })).toHaveLength(2);
  },
);

it.each([
  ['product template', '../cli/templates/product/design/DESIGN.md'],
  ['skill direction', '../../.claude/skills/ape-design-system/references/directions/warm-human.md'],
  ['playground', '../../apps/playground/design/DESIGN.md'],
])(
  'FU51 keeps the product title and all choices for prose-only %s directions',
  async (_label, file) => {
    const state = approved();
    if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
    const words = await brandWords(readFileSync(resolve(file), 'utf8'));
    state.plan.themeDirection = words.themeDirection;
    state.plan.brand = null;
    state.plan.brandChanged = true;
    state.agents.file.level = 'auto';
    state.effectiveLevel = 'auto';
    render(
      <LoopLocale>
        <ServedBrand state={state} actions={studioActions(vi.fn())} onStep={vi.fn()} />
      </LoopLocale>,
    );
    expect(words).not.toHaveProperty('themeDirection');
    expect(screen.getByRole('heading', { level: 1, name: state.product.name })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change to: Warm' })).toHaveProperty(
      'disabled',
      false,
    );
  },
);

it.each(['en', 'es'] as const)(
  'FU51 matches a Spanish applied name in either UI locale (%s)',
  (locale) => {
    const state = approved();
    if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
    state.plan.themeDirection = 'Cálido';
    state.agents.file.level = 'auto';
    state.effectiveLevel = 'auto';
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Cálido' })).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /^(Change to|Cambiar a): (Warm|Cálido)$/ }),
    ).toBeNull();
    expect(screen.getAllByRole('button', { name: /^(Change to|Cambiar a)/ })).toHaveLength(2);
  },
);

it.each(['Warm and human', 'Warmer', 'Warm and', 'Warm pottery'])(
  'FU51 keeps a different direction offered when its words overlap %s',
  (name) => {
    const state = approved();
    if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
    state.plan.themeDirection = name;
    state.plan.brand = null;
    state.plan.brandChanged = true;
    state.agents.file.level = 'auto';
    state.effectiveLevel = 'auto';
    render(
      <LoopLocale>
        <ServedBrand state={state} actions={studioActions(vi.fn())} onStep={vi.fn()} />
      </LoopLocale>,
    );
    expect(screen.getByRole('heading', { level: 1, name })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change to: Warm' })).toHaveProperty(
      'disabled',
      false,
    );
  },
);

it.each([
  ['en', 'neutral', 'Clear and calm', 'Bold'],
  ['en', 'soft', 'Warm and human', 'Bold'],
  ['es', 'neutral', 'Claro y sereno', 'Audaz'],
  ['es', 'soft', 'Cálido y humano', 'Audaz'],
] as const)(
  'FU51 keeps the base entry as the product card when its name matches (%s, %s)',
  (locale, base, name, alternative) => {
    const state = approved(base);
    if (!state.plan || !state.agents.file) throw new Error('missing plan or agents');
    state.plan.themeDirection = name;
    state.agents.file.level = 'auto';
    state.effectiveLevel = 'auto';
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    expect(screen.getByRole('heading', { level: 1, name })).toBeTruthy();
    expect(screen.getByText(colors['brand-solid'])).toBeTruthy();
    // The three offered starters stay; the product card is not offered again.
    expect(screen.getAllByRole('button', { name: /^(Change to|Cambiar a)/ })).toHaveLength(3);
    expect(
      screen.getByRole('button', { name: new RegExp(`^(Change to|Cambiar a): ${alternative}$`) }),
    ).toBeTruthy();
  },
);

it.each([
  ['en', 'neutral', 'Starts from Neutral'],
  ['en', 'soft', 'Starts from Soft'],
  ['es', 'neutral', 'Parte de Neutral'],
  ['es', 'soft', 'Parte de Suave'],
] as const)(
  'shows the product base before a direction is picked (%s, %s)',
  (locale, base, label) => {
    const state = approved(base);
    if (!state.plan) throw new Error('missing plan');
    state.plan.brand = null;
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    const title = screen.getByRole('heading', { level: 2, name: state.product.name });
    expect(title.nextElementSibling?.textContent).toBe(label);
    expect(screen.queryByRole('heading', { level: 1, name: state.product.name })).toBeNull();
  },
);

it.each([
  ['en', 'neutral', 'Starts from Neutral'],
  ['en', 'soft', 'Starts from Soft'],
  ['es', 'neutral', 'Parte de Neutral'],
  ['es', 'soft', 'Parte de Suave'],
] as const)('draws the approved product colors and base (%s, %s)', (locale, base, label) => {
  const { container } = render(
    <LoopLocale locale={locale}>
      <AppUrl url="https://product.example.test">
        <ServedBrand state={approved(base)} actions={studioActions(vi.fn())} />
      </AppUrl>
    </LoopLocale>,
  );
  expect(screen.getByRole('heading', { level: 1, name: 'Loop product' })).toBeTruthy();
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.getByText(/ · Loop product · /)).toBeTruthy();
  for (const value of Object.values(colors)) expect(screen.getByText(value)).toBeTruthy();
  const brand = screen.getByText(colors['brand-solid']);
  expect(
    (brand.parentElement?.firstElementChild as HTMLElement | undefined)?.style.backgroundColor,
  ).toBe('rgb(166, 75, 54)');
  expect(screen.queryByText(themes[base].color.light['brand-solid'])).toBeNull();
  expect(container.querySelector('iframe')).not.toBeNull();
  expect(container.querySelector('iframe')?.src).not.toContain(`theme=${base}`);
  expect(screen.queryByText('The brand changed since it was approved')).toBeNull();
});

it.each([
  ['en', 'The brand changed since it was approved', 'Approve the brand', 'Save this step'],
  ['es', 'La marca ha cambiado desde que se aprobó', 'Aprobar la marca', 'Guardar este paso'],
] as const)(
  'explains a changed or legacy approval and asks again (%s)',
  async (locale, reason, approve, save) => {
    const state = approved();
    if (!state.plan) throw new Error('missing plan');
    state.plan.brand = null;
    state.plan.brandChanged = true;
    const post = vi.fn(async () => ({ ok: true, files: [] }));
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(post)} />
      </LoopLocale>,
    );
    expect(screen.getAllByText(reason)).toHaveLength(1);
    expect(screen.getByText(reason).closest('[role="alert"]')).toBeTruthy();
    expect(screen.getByRole('button', { name: approve })).toHaveProperty('disabled', true);
    expect(screen.queryByText(/Approved by|Aprobado por/)).toBeNull();
    // The file list asks for itself on opening; a clean one needs no Save.
    await waitFor(() => expect(screen.queryByRole('button', { name: save })).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: approve })).toHaveProperty('disabled', false),
    );
    fireEvent.click(screen.getByRole('button', { name: approve }));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/api/approve', {
        kind: 'brand',
        direction: 'neutral',
        fingerprint: state.plan?.themeFingerprint,
      }),
    );
  },
);

it('does not substitute preset colors when a product color fact is unavailable', () => {
  const state = approved();
  if (state.plan) state.plan.themeColors = undefined;
  render(
    <LoopLocale>
      <ServedBrand state={state} actions={studioActions(vi.fn())} />
    </LoopLocale>,
  );
  expect(screen.getByRole('heading', { name: 'Loop product' })).toBeTruthy();
  expect(screen.queryByText(themes.neutral.color.light['brand-solid'])).toBeNull();
});

it.each([
  ['en', 'Approve the brand', 'Save this step', 'The colors changed. Look again, then approve.'],
  [
    'es',
    'Aprobar la marca',
    'Guardar este paso',
    'Los colores han cambiado. Revísalos y luego aprueba.',
  ],
] as const)(
  'sends the shown fingerprint and translates a stale refusal (%s)',
  async (locale, approve, save, sentence) => {
    const state = approved();
    if (!state.plan) throw new Error('missing plan');
    state.plan.brand = null;
    state.plan.brandChanged = true;
    state.plan.themeFingerprint = 'what-the-card-showed';
    const post = vi.fn(async (path: string) =>
      path === '/api/save'
        ? { ok: true, files: [] }
        : { reason: 'brand-stale', error: 'The colors changed. Look again, then approve.' },
    );
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(post)} />
      </LoopLocale>,
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: save })).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: approve })).toHaveProperty('disabled', false),
    );
    fireEvent.click(screen.getByRole('button', { name: approve }));
    await screen.findByText(sentence);
    expect(post).toHaveBeenLastCalledWith('/api/approve', {
      kind: 'brand',
      direction: 'neutral',
      fingerprint: 'what-the-card-showed',
    });
    expect(screen.queryByText(/Approved by|Aprobado por/)).toBeNull();
  },
);

it('remounts the product preview when the displayed fingerprint and colors change', () => {
  const state = approved();
  const draw = () => (
    <LoopLocale>
      <AppUrl url="https://product.example.test">
        <ServedBrand state={state} actions={studioActions(vi.fn())} />
      </AppUrl>
    </LoopLocale>
  );
  const view = render(draw());
  const frame = view.container.querySelector('iframe');
  if (!state.plan) throw new Error('missing plan');
  state.plan.themeFingerprint = 'new-colors';
  state.plan.themeColors = { ...colors, 'brand-solid': '#923e2b' };
  view.rerender(draw());
  expect(view.container.querySelector('iframe')).not.toBe(frame);
  expect(screen.getByText('#923e2b')).toBeTruthy();
});

it.each([
  [
    'en',
    'Approve the brand',
    'Save this step',
    'Wait for the current brand colors before approving.',
  ],
  [
    'es',
    'Aprobar la marca',
    'Guardar este paso',
    'Espera a que se carguen los colores actuales de la marca antes de aprobar.',
  ],
] as const)(
  'disables approval with a reason until the fingerprint exists (%s)',
  async (locale, approve, save, reason) => {
    const state = approved();
    if (!state.plan) throw new Error('missing plan');
    state.plan.brand = null;
    state.plan.brandChanged = true;
    state.plan.themeFingerprint = undefined;
    const post = vi.fn(async () => ({ ok: true, files: [] }));
    const draw = () => (
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(post)} />
      </LoopLocale>
    );
    const view = render(draw());
    await waitFor(() => expect(screen.queryByRole('button', { name: save })).toBeNull());
    const button = screen.getByRole('button', { name: approve });
    expect(button).toHaveProperty('disabled', true);
    const description = screen.getByText(reason);
    expect(button.getAttribute('aria-describedby')).toBe(description.id);
    fireEvent.click(button);
    expect(post).not.toHaveBeenCalledWith('/api/approve', expect.anything());
    state.plan.themeFingerprint = 'the-current-colors';
    view.rerender(draw());
    // New colors open a fresh review, which lists itself again.
    await waitFor(() => expect(screen.queryByRole('button', { name: save })).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: approve })).toHaveProperty('disabled', false),
    );
    fireEvent.click(screen.getByRole('button', { name: approve }));
    expect(post).toHaveBeenLastCalledWith('/api/approve', {
      kind: 'brand',
      direction: 'neutral',
      fingerprint: 'the-current-colors',
    });
  },
);

it.each([
  ['en', 'Type and shape'],
  ['es', 'Tipografía y forma'],
] as const)(
  'omits preset font and corner claims beside the product colors (%s)',
  (locale, shape) => {
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={approved()} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    expect(screen.getByText(colors['brand-solid'])).toBeTruthy();
    expect(screen.queryByText(shape)).toBeNull();
    expect(screen.queryByText(/Inter|Corners|Esquinas/)).toBeNull();
  },
);

it.each(['en', 'es'] as const)('shows only the product voice when supplied (%s)', (locale) => {
  const state = approved();
  if (!state.plan) throw new Error('missing plan');
  state.plan.themeVoice = 'Warm and earthy, like a friend at the pottery table.';
  render(
    <LoopLocale locale={locale}>
      <ServedBrand state={state} actions={studioActions(vi.fn())} />
    </LoopLocale>,
  );
  expect(screen.getByText(state.plan.themeVoice)).toBeTruthy();
  expect(screen.queryByText(/competent colleague|colega competente/i)).toBeNull();
  expect(screen.queryByText(/Saved\. Your|Guardado\./)).toBeNull();
});

it.each([
  ['en', 'Voice'],
  ['es', 'Voz'],
] as const)('omits the voice panel when the product has no voice (%s)', (locale, voice) => {
  render(
    <LoopLocale locale={locale}>
      <ServedBrand state={approved()} actions={studioActions(vi.fn())} />
    </LoopLocale>,
  );
  expect(screen.queryByText(voice)).toBeNull();
  expect(screen.queryByText(/competent colleague|colega competente/i)).toBeNull();
});
