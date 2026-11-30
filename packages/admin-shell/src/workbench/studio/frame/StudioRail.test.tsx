import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../i18n/index.ts';
import { LOOP_STAGES } from '../types.ts';
import { COMPUTER, FOUNDATIONS, PLACES } from './PlaceList.tsx';
import { StudioRail } from './StudioRail.tsx';

describe('rail accessible names', () => {
  it.each([false, true])('names every step and tool by its label, collapsed=%s', (collapsed) => {
    const go = vi.fn();
    const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
    render(
      <I18nProvider translator={translator}>
        <StudioRail
          rail={{ form: 'loop', stage: 'brand' }}
          page="brief"
          collapsed={collapsed}
          product={{ name: 'Product', branch: 'main', agent: { name: 'Codex', line: '' } }}
          onGo={go}
        />
      </I18nProvider>,
    );
    const rail = screen.getByRole('navigation');
    for (const id of LOOP_STAGES) {
      const step = translator.t('en', `studio.frame.page.${id}`);
      const label = id === 'brand' ? translator.t('en', 'studio.frame.rail.next', { step }) : step;
      const button = within(rail).getByRole('button', { name: label });
      expect(button.getAttribute('aria-label')).toBe(label);
      fireEvent.click(button);
      expect(go).toHaveBeenLastCalledWith(id);
    }
  });

  it.each([false, true])(
    'leaves this computer’s pages out of the rail, collapsed=%s',
    (collapsed) => {
      const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
      render(
        <I18nProvider translator={translator}>
          <StudioRail
            rail={{ form: 'loop', stage: 'brand' }}
            page="brief"
            collapsed={collapsed}
            product={{ name: 'Product', branch: 'main', agent: { name: 'Codex', line: '' } }}
            onGo={() => {}}
          />
        </I18nProvider>,
      );
      const rail = screen.getByRole('navigation');
      for (const { id } of COMPUTER) {
        const name = translator.t('en', `studio.frame.page.${id}`);
        // The agent's foot is its own button, named by the agent; "Agents" itself is in Settings.
        if (id === 'agents') continue;
        expect(within(rail).queryByRole('button', { name })).toBeNull();
      }
      expect(within(rail).queryByRole('button', { name: 'Agents' })).toBeNull();
    },
  );

  it('shows one legend line for the shield and the default agent as the foot', () => {
    const go = vi.fn();
    const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
    const product = { name: 'Product', branch: 'main', agent: { name: 'Codex', line: '' } };
    const { rerender } = render(
      <I18nProvider translator={translator}>
        <StudioRail
          rail={{ form: 'loop', stage: 'brand' }}
          page="brief"
          collapsed={false}
          product={product}
          onGo={go}
        />
      </I18nProvider>,
    );
    const rail = screen.getByRole('navigation');
    expect(within(rail).getByText('Steps a person approves')).toBeTruthy();
    expect(within(rail).queryByText('Always a person')).toBeNull();
    const foot = within(rail).getByRole('button', { name: 'Codex · default' });
    expect(within(foot).getByText('Default agent')).toBeTruthy();
    fireEvent.click(foot);
    expect(go).toHaveBeenLastCalledWith('agents');
    // The legend belongs to the loop; the places form has no shield to explain.
    rerender(
      <I18nProvider translator={translator}>
        <StudioRail
          rail={{ form: 'places', marks: {} }}
          page="work"
          collapsed={false}
          product={{ ...product, agent: { name: 'Codex', line: '', busy: true } }}
          onGo={go}
        />
      </I18nProvider>,
    );
    expect(screen.queryByText('Steps a person approves')).toBeNull();
    expect(screen.getByText('Working')).toBeTruthy();
  });

  it('keeps counts, metadata and hints out of the places button names', () => {
    const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
    render(
      <I18nProvider translator={translator}>
        <StudioRail
          rail={{ form: 'places', marks: { work: { count: 3 }, plan: { meta: 'v4' } } }}
          page="work"
          collapsed={false}
          product={{ name: 'Product', branch: 'main', agent: { name: 'Codex', line: '' } }}
          onGo={() => {}}
        />
      </I18nProvider>,
    );
    const rail = screen.getByRole('navigation');
    for (const { id } of [...PLACES, ...FOUNDATIONS])
      expect(
        within(rail).getByRole('button', {
          name: translator.t(
            'en',
            `studio.frame.${id === 'release' || id === 'live' ? 'place' : 'page'}.${id}`,
          ),
        }),
      ).toBeTruthy();
  });
});
