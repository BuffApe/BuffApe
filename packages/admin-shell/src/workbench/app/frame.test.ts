import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { expect, it, vi } from 'vitest';
import { studioCatalog } from '../studio/i18n/index.ts';
import { frameProps } from './frame.ts';

const facts: StudioState = {
  product: { name: 'Example', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
  plan: {
    brief: {
      kind: 'b2b',
      sections: {
        'The idea': 'Write',
        'Who it is for': 'Teams',
        'How it earns': 'Subscription',
        'Must do': 'Save',
      },
    },
    milestones: [{ name: 'First', changes: ['C-001'] }],
    changes: [
      {
        id: 'C-001',
        title: 'Write',
        milestone: 'First',
        type: 'feature',
        dependsOn: [],
        touches: [],
        branch: 'change/C-001',
        state: 'planned',
      },
    ],
    journeys: [],
    brand: null,
  },
  chats: [
    {
      id: 'brief',
      title: 'brief',
      agent: 'claude',
      state: 'running',
    },
  ],
};

it('keeps the rail at the running step while the files advance, without changing the page', () => {
  const state = structuredClone(facts);
  const ui = {
    page: 'brand' as const,
    dark: false,
    panelOpen: true,
    onGo: vi.fn(),
    onDark: vi.fn(),
    onPanel: vi.fn(),
    actions: { level: vi.fn() },
    t: (key: string) => key,
  };
  expect(frameProps(state, ui)).toMatchObject({
    page: 'brand',
    rail: { form: 'loop', stage: 'brief' },
  });
  state.chats = state.chats?.map((chat) => ({ ...chat, state: 'idle' }));
  expect(frameProps(state, ui).rail).toEqual({ form: 'loop', stage: 'brand' });
});

it('tells the settings when the host starts the agents, and says nothing otherwise', () => {
  const ui = {
    page: 'brief' as const,
    dark: false,
    panelOpen: true,
    onGo: vi.fn(),
    onDark: vi.fn(),
    onPanel: vi.fn(),
    actions: { level: vi.fn() },
    t: (key: string) => key,
  };
  expect(frameProps({ ...facts, hostLaunched: true }, ui).product.hostLaunched).toBe(true);
  expect(frameProps(facts, ui).product).not.toHaveProperty('hostLaunched');
  expect(frameProps({ ...facts, hostLaunched: false }, ui).product).not.toHaveProperty(
    'hostLaunched',
  );
});

it.each(['en', 'es'])('maps the running signal and truthful composer hints in %s', (locale) => {
  const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
  const ui = {
    page: 'brief' as const,
    dark: false,
    panelOpen: true,
    onGo: vi.fn(),
    onDark: vi.fn(),
    onPanel: vi.fn(),
    actions: { level: vi.fn() },
    t,
  };
  const loop =
    locale === 'en'
      ? "Enter to send · it writes this step's files on main"
      : 'Intro para enviar · escribe los archivos de este paso en main';
  const change =
    locale === 'en'
      ? "Enter to send · it works on C-001's branch"
      : 'Intro para enviar · trabaja en la rama de C-001';
  for (const page of ['brief', 'plan', 'brand', 'journeys', 'structure', 'prototype'] as const)
    expect(frameProps(facts, { ...ui, page }).agent.note).toBe(loop);
  for (const work of ['coding', 'tests', 'validation', 'fixes'] as const) {
    const chat: Chat = {
      id: 'change',
      page: 'work',
      title: 'work',
      work,
      change: 'C-001',
      agent: 'claude',
      state: 'running',
      messages: [],
    };
    expect(frameProps(facts, { ...ui, page: 'work', chat }).agent).toMatchObject({
      note: change,
      running: true,
    });
    chat.state = 'idle';
    expect(frameProps(facts, { ...ui, page: 'work', chat }).agent.running).toBe(false);
  }
});
