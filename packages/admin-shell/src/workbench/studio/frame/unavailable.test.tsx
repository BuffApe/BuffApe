import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { BUILT_PLACES } from '../../app/built-places.ts';
import { StudioPlaces } from '../../app/places.ts';
import { studioCatalog } from '../i18n/index.ts';
import { AgentsPage } from '../loop/AgentsPage.tsx';
import { StudioRail } from './StudioRail.tsx';
import { TopBar } from './TopBar.tsx';

const facts: StudioState = {
  product: { name: 'Product', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};

function mount(ui: ReactNode, locale: string, state = facts) {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  return {
    t: (key: string, values?: Record<string, string>) => translator.t(locale, key, values),
    ...render(
      <I18nProvider translator={translator}>
        <StudioPlaces state={state} page="agents">
          {ui}
        </StudioPlaces>
      </I18nProvider>,
    ),
  };
}

/** The small "why" beside a control: closed at first, one tap opens its reason in place, another closes it. */
function explanation(control: string, why: string) {
  const button = screen.getByRole('button', { name: why });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  const controls = button.getAttribute('aria-controls') ?? '';
  expect(document.getElementById(controls)).toBeNull();
  button.focus();
  fireEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  const reason = document.getElementById(controls);
  expect(reason?.hidden).toBe(false);
  fireEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById(controls)).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(control).toBeTruthy();
  fireEvent.click(button);
  return document.getElementById(controls) as HTMLElement;
}

describe.each(['en', 'es'])('%s served unavailable controls', (locale) => {
  it('shows the project as plain text and offers no Help or disclosure without callbacks', () => {
    const { t } = mount(
      <TopBar product={studioSample.product} level="guide" dark={false} compact={false} />,
      locale,
    );
    expect(screen.getByText(studioSample.product.name)).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: t('studio.frame.project', { name: studioSample.product.name }),
      }),
    ).toBeNull();
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('button', { name: /¿?Why|Por qué/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('studio.frame.settings') }));
    expect(screen.queryByRole('button', { name: t('studio.frame.help') })).toBeNull();
  });

  it('leaves working host project and Help callbacks available', () => {
    const onProject = vi.fn();
    const onHelp = vi.fn();
    const { t } = mount(
      <TopBar
        product={studioSample.product}
        level="guide"
        dark={false}
        compact={false}
        onProject={onProject}
        onHelp={onHelp}
      />,
      locale,
    );
    expect(screen.queryByRole('group')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('studio.frame.settings') }));
    fireEvent.click(screen.getByRole('button', { name: t('studio.frame.help') }));
    fireEvent.click(
      screen.getByRole('button', {
        name: t('studio.frame.project', { name: studioSample.product.name }),
      }),
    );
    expect(onProject).toHaveBeenCalledOnce();
    expect(onHelp).toHaveBeenCalledOnce();
  });

  it('says the two agent policies as plain lines with no control to press', () => {
    const onAction = vi.fn();
    mount(<AgentsPage sample={studioSample} onAction={onAction} />, locale);
    const { t } = mount(<span />, locale);
    for (const key of ['fallback', 'crossLine']) {
      expect(screen.getByText(t(`studio.loop.agents.${key}`))).toBeTruthy();
    }
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /¿?Why|Por qué/ })).toBeNull();
    expect(onAction).not.toHaveBeenCalled();
  });

  it('explains Live in the expanded rail, leading with not built', () => {
    const onGo = vi.fn();
    const { t } = mount(
      <StudioRail
        rail={{ form: 'loop', stage: 'brief' }}
        page="brief"
        collapsed={false}
        product={studioSample.product}
        places={BUILT_PLACES}
        onGo={onGo}
      />,
      locale,
    );
    const label = t('studio.frame.page.live');
    const detail = explanation(label, t('studio.unavailable.why', { control: label }));
    expect(detail.querySelector('strong')?.textContent).toBe(
      t('studio.unavailable.cause.notBuilt'),
    );
    expect(detail.textContent).toContain(t('studio.unavailable.reason.live', { page: label }));
    expect(detail.textContent).toContain(t('studio.unavailable.cause.unknown'));
    expect(detail.textContent).toContain(t('studio.unavailable.reason.unknown'));
    expect(detail.textContent).toContain(t('studio.unavailable.reason.setup'));
    const live = screen.getByRole('button', { name: label });
    expect(live).toHaveProperty('disabled', true);
    expect(live.getAttribute('aria-describedby')).toBeTruthy();
    fireEvent.click(live);
    expect(onGo).not.toHaveBeenCalled();
  });

  it('keeps the collapsed rail to one 44 px row that a hidden reason describes', () => {
    const { t } = mount(
      <StudioRail
        rail={{ form: 'loop', stage: 'brief' }}
        page="brief"
        collapsed
        product={studioSample.product}
        places={BUILT_PLACES}
        onGo={() => {}}
      />,
      locale,
    );
    const label = t('studio.frame.page.live');
    expect(
      screen.queryByRole('button', { name: t('studio.unavailable.why', { control: label }) }),
    ).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
    const live = screen.getByRole('button', { name: label });
    expect(live).toHaveProperty('disabled', true);
    const reason = document.getElementById(live.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toContain(t('studio.unavailable.cause.notBuilt'));
    expect(reason?.textContent).toContain(t('studio.unavailable.reason.live', { page: label }));
    expect(reason?.textContent).toContain(t('studio.unavailable.reason.unknown'));
    expect(reason?.textContent).toContain(t('studio.unavailable.reason.setup'));
    expect(live.style.minBlockSize).toBe('var(--control-lg)');
  });

  it('uses an explicit missing release right without claiming setup is known', () => {
    const { t } = mount(
      <StudioRail
        rail={{ form: 'loop', stage: 'brief' }}
        page="brief"
        collapsed={false}
        product={studioSample.product}
        places={BUILT_PLACES}
        onGo={() => {}}
      />,
      locale,
      { ...facts, viewer: { name: 'Reader', role: 'viewer', rights: [] } },
    );
    const label = t('studio.frame.page.live');
    const detail = explanation(label, t('studio.unavailable.why', { control: label }));
    expect(detail.textContent).toContain(t('studio.unavailable.cause.rights'));
    expect(detail.textContent).toContain(t('studio.unavailable.reason.rights'));
    expect(detail.textContent).toContain(t('studio.unavailable.cause.notBuilt'));
    expect(detail.textContent).not.toContain(t('studio.unavailable.reason.unknown'));
  });
});
