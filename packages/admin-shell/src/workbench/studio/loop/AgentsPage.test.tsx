import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { AgentsPage } from './AgentsPage.tsx';

const labels = [
  'Planning a change',
  'Design and prototype',
  'Coding',
  'Tests',
  'Final validation',
  'Fixing errors',
];

function mount(assigned = false, locale = 'en', defaultCodex = false) {
  const onSet = vi.fn();
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const agents = [
    { id: 'claude', name: 'Claude Code', by: 'Anthropic', state: 'ready' as const },
    { id: 'codex', name: 'Codex', by: 'OpenAI', state: 'setup' as const },
  ].map((agent) => ({
    ...agent,
    ...(agent.id === (defaultCodex ? 'codex' : 'claude') ? { job: 'default' as const } : {}),
  }));
  const sample = {
    ...studioSample,
    contained: true,
    agents,
    roles: studioSample.roles.map((role) => ({
      ...role,
      who: assigned && role.id !== 'loop' ? 'codex' : undefined,
    })),
  };
  render(
    <I18nProvider translator={translator}>
      <AgentsPage sample={sample} onSet={onSet} />
    </I18nProvider>,
  );
  return onSet;
}

describe('Agents work choices', () => {
  it('names all six comboboxes with their work labels (UX-048)', () => {
    const translator = createI18n({ catalogs: [adminCatalog, studioCatalog] });
    render(
      <I18nProvider translator={translator}>
        <AgentsPage sample={studioSample} />
      </I18nProvider>,
    );
    for (const name of labels) expect(screen.getByRole('combobox', { name })).toBeTruthy();
  });

  it.each(['en', 'es'])('explains setup and links to both Windows paths in %s', (locale) => {
    mount(false, locale);
    expect(
      screen.getByText(locale === 'en' ? 'Needs setup' : 'Necesita configuración'),
    ).toBeTruthy();
    const link = screen.getByRole('link', {
      name: locale === 'en' ? 'Windows setup instructions' : 'Instrucciones para Windows',
    });
    expect(link.getAttribute('href')).toBe('https://developers.openai.com/codex/windows');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
    expect(link.parentElement?.textContent).toContain('WSL');
    for (const select of screen.getAllByRole('combobox'))
      expect(within(select).queryByRole('option', { name: /Codex/ })).toBeNull();
    const codex = screen.getByText('Codex', { selector: 'strong' }).closest('li') as HTMLElement;
    expect(within(codex).queryByRole('button')).toBeNull();
  });

  it.each([
    ['en', 'Model and effort changes apply once plan/agents.md is committed on main.'],
    [
      'es',
      'Los cambios de modelo y esfuerzo se aplican cuando se guarda plan/agents.md en un commit de main.',
    ],
  ])('explains when model and effort changes apply in %s', (locale, note) => {
    mount(false, locale);
    expect(screen.getByText(note)).toBeTruthy();
  });

  it('keeps every saved Codex choice with a note and lets the person change it', () => {
    const onSet = mount(true);
    expect(onSet).not.toHaveBeenCalled();
    for (const name of labels) {
      const select = screen.getByRole('combobox', { name });
      expect(select).toHaveProperty('value', 'codex');
      expect(within(select).getByRole('option', { name: 'Codex (needs setup)' })).toBeTruthy();
    }
    fireEvent.change(screen.getByRole('combobox', { name: 'Coding' }), {
      target: { value: 'claude' },
    });
    expect(onSet).toHaveBeenCalledWith('coding', 'claude');
  });

  it('keeps an inherited Codex default with its setup note without assigning it anew', () => {
    const onSet = mount(false, 'en', true);
    for (const name of labels) {
      const select = screen.getByRole('combobox', { name });
      expect(select).toHaveProperty('value', '');
      expect(within(select).getByRole('option', { name: /Codex.*needs setup/ })).toBeTruthy();
    }
    expect(onSet).not.toHaveBeenCalled();
  });
});

type Found = 'ready' | 'signin' | 'missing' | 'soon' | 'setup';
function mountStates(
  states: { claude: Found; codex: Found; cursor?: Found },
  who?: string,
  held = false,
  locale = 'en',
  first = 'codex',
) {
  const onSet = vi.fn();
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const agents = [
    { id: 'claude', name: 'Claude Code', by: 'Anthropic', state: states.claude },
    { id: 'codex', name: 'Codex', by: 'OpenAI', state: states.codex, ...(held ? { held } : {}) },
    ...(states.cursor
      ? [{ id: 'cursor', name: 'Cursor', by: 'Anysphere', state: states.cursor }]
      : []),
  ].map((agent) => ({ ...agent, ...(agent.id === first ? { job: 'default' as const } : {}) }));
  const sample = {
    ...studioSample,
    contained: true,
    agents,
    roles: studioSample.roles.map((role) => ({
      ...role,
      who: who && role.id !== 'loop' ? who : undefined,
    })),
  };
  render(
    <I18nProvider translator={translator}>
      <AgentsPage sample={sample} onSet={onSet} />
    </I18nProvider>,
  );
  return onSet;
}

describe('Agents that are not found or not here yet', () => {
  it('names a missing default as not found, without asking for setup', () => {
    mountStates({ claude: 'ready', codex: 'missing' });
    const coding = screen.getByRole('combobox', { name: 'Coding' });
    expect(
      within(coding).getByRole('option', { name: 'Default (Codex) (CLI not found)' }),
    ).toBeTruthy();
    expect(within(coding).queryByRole('option', { name: /needs setup/ })).toBeNull();
  });

  it('names a default that is coming soon, in Spanish too', () => {
    mountStates({ claude: 'ready', codex: 'soon' }, undefined, false, 'es');
    const coding = screen.getByRole('combobox', { name: 'Programación' });
    expect(
      within(coding).getByRole('option', { name: 'Por defecto (Codex) (próximamente)' }),
    ).toBeTruthy();
  });

  it.each(['missing', 'soon'] as const)('does not inherit a %s default', (state) => {
    const onSet = mountStates({ claude: 'ready', codex: state }, 'claude');
    fireEvent.change(screen.getByRole('combobox', { name: 'Coding' }), { target: { value: '' } });
    expect(onSet).not.toHaveBeenCalled();
  });

  it('keeps a saved choice that is missing or soon, says so and lets the person change it', () => {
    const onSet = mountStates({ claude: 'ready', codex: 'ready', cursor: 'soon' }, 'cursor');
    const coding = screen.getByRole('combobox', { name: 'Coding' });
    expect(coding).toHaveProperty('value', 'cursor');
    expect(within(coding).getByRole('option', { name: 'Cursor (coming soon)' })).toBeTruthy();
    expect(screen.getAllByText(/Your saved choice is kept/).length).toBeGreaterThan(0);
    fireEvent.change(coding, { target: { value: 'claude' } });
    expect(onSet).toHaveBeenCalledWith('coding', 'claude');
  });

  it('names a saved missing agent as not found', () => {
    mountStates({ claude: 'ready', codex: 'missing' }, 'codex');
    const coding = screen.getByRole('combobox', { name: 'Coding' });
    expect(coding).toHaveProperty('value', 'codex');
    expect(within(coding).getByRole('option', { name: 'Codex (CLI not found)' })).toBeTruthy();
  });

  it('keeps a held ready agent out of every choice and out of Make default, as ready in the list', () => {
    mountStates({ claude: 'ready', codex: 'ready' }, undefined, true, 'en', 'claude');
    for (const select of screen.getAllByRole('combobox'))
      expect(within(select).queryByRole('option', { name: /Codex/ })).toBeNull();
    const codex = screen.getByText('Codex', { selector: 'strong' }).closest('li') as HTMLElement;
    expect(within(codex).getByText('Ready')).toBeTruthy();
    expect(within(codex).queryByRole('button', { name: 'Make default' })).toBeNull();
  });
});
