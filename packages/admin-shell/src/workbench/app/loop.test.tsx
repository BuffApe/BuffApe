import type { Chat, PlanFacts, StudioState } from '@buffcore/contracts/workbench';
import { BRAND_DIRECTIONS, OFFERED_DIRECTIONS } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioCatalog } from '../studio/i18n/index.ts';
import { studioActions } from './actions.ts';
import { frameProps } from './frame.ts';
import { brandProps, briefProps, journeysProps, loopStage, planProps, railStage } from './loop.ts';
import { StudioRoot } from './mount.tsx';

type FileState = StudioState & {
  plan: PlanFacts;
  agents: StudioState['agents'] & { file: NonNullable<StudioState['agents']['file']> };
};
function fixture(): FileState {
  return {
    product: { name: 'Product from disk', branch: 'main' },
    agents: { file: { default: 'codex', work: {}, level: 'guide' }, found: [] },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    runs: {},
    seeds: [],
    plan: {
      brief: null,
      milestones: [],
      changes: [],
      journeys: [],
      brand: null,
      unsaved: [],
      themeFingerprint: 'card-fingerprint',
    },
  };
}
const signature = {
  by: 'owner@example.test',
  at: '2026-11-03T00:00:00.000Z',
  commit: 'a'.repeat(40),
  fingerprint: `soft:${'1'.repeat(64)}`,
};
const translator = createI18n({ catalogs: [studioCatalog] });
const en = translator.forLocale('en');
const es = translator.forLocale('es');
const running: Chat = {
  id: 'brief',
  title: 'brief',
  page: 'brief',
  work: 'loop',
  agent: 'claude',
  state: 'running',
  messages: [],
};
function fill(state: StudioState): PlanFacts {
  const plan = state.plan;
  if (!plan) throw new Error('missing test plan');
  plan.brief = {
    kind: 'b2b',
    sections: {
      'The idea': 'Keep the work in one place',
      'Who it is for': 'Small teams',
      'B2B or B2C': 'B2B',
      'How it earns': 'A subscription',
      'Must do': '- Write\n- Read',
      Later: '- Export',
      'Open questions': 'Which language first?',
    },
  };
  plan.milestones = [{ name: 'The first outcome', changes: ['C-001', 'C-002'] }];
  plan.changes = [
    {
      id: 'C-001',
      title: 'Write a document',
      milestone: 'The first outcome',
      type: 'feature',
      dependsOn: [],
      touches: ['documents', 'home'],
      branch: 'change/C-001-write',
      state: 'planned',
    },
  ];
  plan.journeys = [
    { role: 'Member', where: 'app', names: ['Write the first document'] },
    { role: 'Owner', where: 'console', names: ['Review the team'] },
  ];
  return plan;
}
function api(state: StudioState) {
  const chat: Chat = {
    ...running,
    id: 'brand-chat',
    title: 'brand',
    page: 'brand',
    work: 'design',
    state: 'idle',
  };
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/chats' || url.startsWith('/api/chats/'))
      return new Response(JSON.stringify(chat), { status: init?.method === 'POST' ? 201 : 200 });
    if (init?.method === 'POST' && url === '/api/save')
      return Response.json({ ok: true, files: [] });
    if (init?.method === 'POST' && url === '/api/approve') {
      if (!state.plan) throw new Error('missing test plan');
      state.plan.brand = {
        kind: 'brand',
        signatures: [
          {
            ...signature,
            fingerprint: `${JSON.parse(String(init.body)).direction}:${'1'.repeat(64)}`,
          },
        ],
      };
      return new Response('{}', { status: 201 });
    }
    return new Response(JSON.stringify(state));
  });
}

describe('the loop mappers', () => {
  it('U4 keeps the brief audience, numbered items and questions as lists', () => {
    const state = fixture();
    state.plan.brief = {
      sections: {
        'Who it is for':
          '- Owners and staff using a diary, calendar or calls.\n- Their customers on a phone.',
        'Must do': '1. Book without an account.\n2. Confirm by email.',
        Later: '* Export a calendar.',
        'Open questions': '+ Which plan and how long a trial?\n+ Who can cancel?',
      },
    };
    expect(briefProps(state).brief).toMatchObject({
      who: [
        { role: 'Owners and staff using a diary, calendar or calls.' },
        { role: 'Their customers on a phone.' },
      ],
      must: ['Book without an account.', 'Confirm by email.'],
      later: ['Export a calendar.'],
      questions: [
        { question: 'Which plan and how long a trial?' },
        { question: 'Who can cancel?' },
      ],
    });
  });

  it('U4 passes journey steps to the existing cards without changing plan facts', () => {
    const state = fixture();
    state.plan.journeys = [
      {
        role: 'Customer',
        where: '',
        names: ['Book a service', 'Cancel my booking'],
        steps: { 'Book a service': ['open link', 'pick service', 'confirm'] },
      },
    ];
    const before = structuredClone(state);
    expect(journeysProps(state).journeys[0]?.journeys).toEqual([
      {
        id: 'Book a service',
        name: 'Book a service',
        steps: ['open link', 'pick service', 'confirm'],
        data: '',
        file: 'plan/journeys.md',
      },
      {
        id: 'Cancel my booking',
        name: 'Cancel my booking',
        steps: [],
        data: '',
        file: 'plan/journeys.md',
      },
    ]);
    expect(state).toEqual(before);
  });

  it.each([
    ['claude', 'Claude Code'],
    ['codex', 'Codex'],
    ['opencode', 'OpenCode'],
  ] as const)('U4 uses the Agents display name for %s in every plan page', (id, name) => {
    const state = fixture();
    state.agents.file.default = id;
    for (const props of [briefProps(state), planProps(state), journeysProps(state)])
      expect(props.product.agent.name).toBe(name);
    expect(brandProps(state, en).product.agent.name).toBe(name);
    expect(briefProps({ ...state, agents: { file: null, found: [] } }).product.agent.name).toBe(
      'Claude Code',
    );
  });

  it.each([
    [
      en,
      'Companies use it for their people.',
      'Each company’s admin may have journeys of their own.',
    ],
    [
      es,
      'Las empresas lo usan para su gente.',
      'El administrador de cada empresa puede tener sus propios recorridos.',
    ],
  ] as const)('U4 uses neutral B2B words in each language', (t, brief, journeys) => {
    expect(t('studio.loop.brief.kind.B2B')).toBe(brief);
    expect(t('studio.loop.journeys.B2B')).toBe(journeys);
  });

  it('holds a working step until its chat becomes idle, then follows the files', () => {
    const state = fixture();
    fill(state);
    state.chats = [{ ...running }];
    expect(loopStage(state)).toBe('brand');
    expect(railStage(state)).toBe('brief');
    state.chats = [{ ...running, state: 'idle' }];
    expect(railStage(state)).toBe('brand');
  });

  it.each([
    { ...running, change: 'C-001' },
    { ...running, title: 'other' },
    { ...running, title: 'journeys' },
  ])('ignores chats that cannot hold an earlier step: $title $state $change', (chat) => {
    const state = fixture();
    fill(state);
    state.chats = [chat];
    expect(railStage(state)).toBe('brand');
  });

  it('takes the earliest running step regardless of chat order', () => {
    const state = fixture();
    fill(state);
    state.chats = [{ ...running, id: 'plan', title: 'plan' }, { ...running }];
    expect(railStage(state)).toBe('brief');
    state.chats.reverse();
    expect(railStage(state)).toBe('brief');
    state.plan.brief = null;
    state.chats = [{ ...running, title: 'plan' }];
    expect(railStage(state)).toBe('brief');
  });

  it.each([
    [
      'en',
      en,
      [
        ['Clear', 'Sent to 1 person.', 'Says what happened, then stops.'],
        ['Warm', 'Mia has your message.', 'Friendly and sure, like a good host.'],
        ['Bold', 'Sent. 1 down.', 'Short, fast, a little bold.'],
      ],
    ],
    [
      'es',
      es,
      [
        ['Claro', 'Enviado a 1 persona.', 'Dice qué pasó y no añade más.'],
        ['Cálido', 'Mia ya tiene tu mensaje.', 'Amable y seguro, como un buen anfitrión.'],
        ['Audaz', 'Enviado. Uno menos.', 'Corto, rápido y un poco atrevido.'],
      ],
    ],
  ] as const)('uses BuffCore’s starter direction words in %s', (_locale, t, expected) => {
    const props = brandProps(fixture(), t);
    expect(props.directions.map(({ name, line, voice }) => [name, line, voice])).toEqual(expected);
    expect(props.proto.scenes.app).toBe('');
  });

  it('keeps missing answers unknown without template or sample content', () => {
    const state = fixture();
    expect(briefProps(state).brief).toEqual({
      what: '',
      who: [],
      kind: undefined,
      earns: '',
      must: [],
      later: [],
      questions: [],
    });
    expect(planProps(state).milestones).toEqual([]);
    expect(journeysProps(state).journeys).toEqual([]);
    expect(loopStage(state)).toBe('brief');
    expect(loopStage({ ...state, plan: undefined })).toBe('brief');
  });

  it('maps only the product files, keeps unmatched change files and missing change ids visible, and leaves facts untouched', () => {
    const state = fixture();
    const plan = fill(state);
    const first = plan.changes[0];
    if (!first) throw new Error('missing test change');
    plan.changes.push({
      ...first,
      id: 'C-003',
      title: 'Later work',
      milestone: 'Later',
    });
    const before = structuredClone(state);
    expect(briefProps(state).brief).toMatchObject({
      what: 'Keep the work in one place',
      who: [{ role: 'Small teams' }],
      kind: 'B2B',
      must: ['Write', 'Read'],
      later: ['Export'],
    });
    expect(planProps(state).milestones).toEqual([
      {
        id: 'The first outcome',
        name: 'The first outcome',
        changes: [
          {
            id: 'C-001',
            name: 'Write a document',
            touches: ['documents', 'home'],
            after: [],
            state: 'planned',
          },
          // A change with no file has no state to pass on.
          { id: 'C-002', name: '', touches: [], after: undefined },
        ],
      },
      {
        id: 'Later',
        name: 'Later',
        changes: [
          {
            id: 'C-003',
            name: 'Later work',
            touches: ['documents', 'home'],
            after: [],
            state: 'planned',
          },
        ],
      },
    ]);
    expect(journeysProps(state).journeys[1]).toEqual({
      role: 'Owner',
      where: 'console',
      journeys: [
        {
          id: 'Review the team',
          name: 'Review the team',
          steps: [],
          data: '',
          file: 'plan/journeys.md',
        },
      ],
    });
    expect(state).toEqual(before);
  });

  it('passes git’s state of each change to the plan, merged or started', () => {
    const state = fixture();
    const plan = fill(state);
    const first = plan.changes[0];
    if (!first) throw new Error('missing test change');
    first.state = 'merged';
    plan.changes.push({ ...first, id: 'C-002', state: 'started' });
    const changes = planProps(state).milestones[0]?.changes.map((c) => [c.id, c.state]);
    expect(changes).toEqual([
      ['C-001', 'merged'],
      ['C-002', 'started'],
    ]);
  });

  it('advances only when every earlier step has facts, and moves back when an answer is cleared', () => {
    const state = fixture();
    state.plan.brief = { kind: 'b2b', sections: { 'B2B or B2C': 'B2B' } };
    expect(loopStage(state)).toBe('brief');
    const plan = fill(state);
    plan.milestones = [];
    plan.changes = [];
    expect(loopStage(state)).toBe('plan');
    plan.milestones = [{ name: 'First', changes: ['C-001'] }];
    expect(loopStage(state)).toBe('plan');
    plan.changes = fill(fixture()).changes;
    expect(loopStage(state)).toBe('brand');
    plan.brand = { kind: 'brand', signatures: [signature] };
    plan.journeys = [];
    expect(loopStage(state)).toBe('journeys');
    plan.journeys = [{ role: 'member', where: '', names: [] }];
    expect(loopStage(state)).toBe('journeys');
    plan.journeys = [{ role: 'member', where: '', names: ['Write'] }];
    expect(loopStage(state)).toBe('structure');
    plan.structure = {
      rows: [{ section: 'Home', screen: '/', who: 'member', place: 'app', main: true }],
      notes: ['Phone: tabs; wider: rail.'],
    };
    plan.unsaved = [];
    expect(loopStage(state)).toBe('prototype');
    if (!plan.brief) throw new Error('missing test brief');
    plan.brief.sections['The idea'] = '';
    expect(loopStage(state)).toBe('brief');
  });

  it('uses the same derived stage in the frame and sends approval through the shared action', () => {
    const state = fixture();
    fill(state);
    const post = vi.fn();
    const actions = studioActions(post);
    const frame = frameProps(state, {
      page: 'brief',
      dark: false,
      panelOpen: true,
      onGo: vi.fn(),
      onDark: vi.fn(),
      onPanel: vi.fn(),
      actions,
      t: (key) => key,
    });
    expect(frame.rail).toEqual({ form: 'loop', stage: 'brand' });
    actions.approve?.('soft', 'card-fingerprint');
    expect(post).toHaveBeenCalledWith('/api/approve', {
      kind: 'brand',
      direction: 'soft',
      fingerprint: 'card-fingerprint',
    });
  });

  it.each(['custom-direction', 'soft:bad-hash', 'soft:hash:extra', '<script>text</script>'])(
    'never substitutes a theme for an unknown approval fingerprint: %s',
    (fingerprint) => {
      const state = fixture();
      state.plan.brand = {
        kind: 'brand',
        signatures: [{ ...signature, fingerprint }],
      };
      const props = brandProps(state, es);
      expect(
        props.directions.find((direction) => direction.id === 'custom-direction'),
      ).toBeUndefined();
      expect(props.brandPick.id).toBe('');
    },
  );

  it('offers exactly the shipped directions and decodes the saved key beside its token hash', () => {
    const state = fixture();
    expect([...BRAND_DIRECTIONS].sort()).toEqual(Object.keys(themes).sort());
    expect(brandProps(state, en).directions.map((direction) => direction.id)).toEqual([
      'clear',
      'warm',
      'bold',
    ]);
    expect(brandProps(state, en, 'neutral').brandPick.id).toBe('neutral');
    state.plan.brand = { kind: 'brand', signatures: [signature] };
    expect(brandProps(state, en).brandPick.id).toBe('soft');
    expect(brandProps(state, en, 'neutral').brandPick.id).toBe('soft');
  });

  it('keeps the starter a product already uses beside the three offered ones', () => {
    const state = fixture();
    for (const base of ['neutral', 'soft'] as const) {
      if (state.plan) state.plan.theme = base;
      expect(brandProps(state, en).directions.map((direction) => direction.id)).toEqual([
        'clear',
        'warm',
        'bold',
        base,
      ]);
    }
    if (state.plan) state.plan.theme = 'warm';
    expect(brandProps(state, en).directions.map((direction) => direction.id)).toEqual([
      'clear',
      'warm',
      'bold',
    ]);
  });
});

const unansweredBriefs: PlanFacts['brief'][] = [
  null,
  { sections: {} },
  { sections: { 'The idea': '', 'Who it is for': '  ', 'The jobs': '' } },
];

describe('the served loop pages', () => {
  it.each(unansweredBriefs)('keeps an unanswered brief honest: %j', async (brief) => {
    const state = fixture();
    state.plan.brief = brief;
    state.chats = [{ id: running.id, title: running.title, agent: running.agent, state: 'idle' }];
    const fetch = api(state);
    render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} />);
    await screen.findByRole('heading', { name: 'Product from disk: the brief' });
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.queryByText(/Written by .* from your chat/)).toBeNull();
    const next = screen.getByRole('button', { name: 'Looks right. Make the plan' });
    expect(next).toHaveProperty('disabled', true);
    fireEvent.click(next);
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it.each([
    ['plan', 'Plan — Next', 'Looks right. On to the brand'],
    ['journeys', 'Journeys', 'Looks right. Plan the structure'],
  ] as const)(
    'disables the next step for empty %s, even with headings or roles',
    async (page, name, nextLabel) => {
      window.history.replaceState(null, '', '#/brief');
      const state = fixture();
      fill(state);
      if (page === 'plan') state.plan.changes = [];
      else state.plan.journeys = [{ role: 'Member', where: 'app', names: [] }];
      const fetch = api(state);
      render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} />);
      await screen.findByText('Keep the work in one place');
      fireEvent.click(screen.getByRole('button', { name }));
      const next = screen.getByRole('button', { name: nextLabel });
      expect(next).toHaveProperty('disabled', true);
      fireEvent.click(next);
      expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
    },
  );

  it('shows a saved, authored partial brief and enables Next when it has an answer', async () => {
    const state = fixture();
    state.plan.brief = { sections: { 'The idea': 'An actual answer' } };
    render(<StudioRoot token="local" fetch={api(state) as typeof globalThis.fetch} />);
    await screen.findByText('An actual answer');
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(screen.getByText(/Written by .* from your chat/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Looks right. Make the plan' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('renders unanswered files without invented kind, saved badge or undefined translations', async () => {
    const state = fixture();
    state.chats = [{ id: running.id, title: running.title, agent: running.agent, state: 'idle' }];
    const fetch = api(state);
    const { container } = render(
      <StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} />,
    );
    await screen.findByRole('heading', { name: 'Product from disk: the brief' });
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.queryByText('B2B')).toBeNull();
    expect(container.textContent).not.toContain('undefined');
  });

  it('renders the brief and plan from the files and lets the person see every journey role', async () => {
    window.history.replaceState(null, '', '#/brief');
    const state = fixture();
    fill(state);
    const fetch = api(state);
    render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} />);
    await screen.findByText('Keep the work in one place');
    // The summary and each section's folded preview repeat the brief's own words.
    expect(screen.getAllByText('Small teams').length).toBeGreaterThan(0);
    expect(screen.getAllByText('A subscription').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Plan/ }));
    expect(screen.getByText('The first outcome')).toBeTruthy();
    expect(screen.getByText('Write a document')).toBeTruthy();
    expect(screen.getByText('C-002')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Journeys/ }));
    expect(screen.getByText('Write the first document')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Owner (1)' }));
    expect(screen.getByText('Review the team')).toBeTruthy();
    expect(screen.queryByText('Write the first document')).toBeNull();
  });

  it('renders several milestones with distinct keys and no React key warning', async () => {
    const state = fixture();
    const plan = fill(state);
    plan.milestones.push({ name: 'The next outcome', changes: [] });
    const ids = planProps(state).milestones.map((milestone) => milestone.id);
    expect(ids).toEqual(['The first outcome', 'The next outcome']);
    expect(new Set(ids).size).toBe(ids.length);
    const errors = vi.spyOn(console, 'error');
    try {
      render(<StudioRoot token="local" fetch={api(state) as typeof globalThis.fetch} />);
      await screen.findByText('Product from disk');
      fireEvent.click(screen.getByRole('button', { name: /Plan/ }));
      expect(screen.getByText('The first outcome')).toBeTruthy();
      expect(screen.getByText('The next outcome')).toBeTruthy();
      expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key|unique.*key/i);
    } finally {
      errors.mockRestore();
    }
  });

  it('does not draw an unknown stored direction as a brand card', async () => {
    const state = fixture();
    fill(state);
    state.plan.brand = {
      kind: 'brand',
      signatures: [{ ...signature, fingerprint: 'unknown:text' }],
    };
    render(<StudioRoot token="local" fetch={api(state) as typeof globalThis.fetch} />);
    await screen.findByText('Product from disk');
    fireEvent.click(screen.getByRole('button', { name: /Brand/ }));
    expect(screen.queryByText('unknown:text')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve the brand' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Start from this one' })).toHaveLength(
      OFFERED_DIRECTIONS.length,
    );
    expect(loopStage(state)).toBe('brand');
  });

  it.each(['auto', 'guide', 'review', 'lead'] as const)(
    'only approves on the person’s click at level %s, then shows the saved signer',
    async (level) => {
      const state = fixture();
      fill(state);
      state.agents.file.level = level;
      state.plan.theme = 'soft';
      const fetch = api(state);
      render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} />);
      await screen.findAllByText('Product from disk');
      fireEvent.click(screen.getByRole('button', { name: /Brand/ }));
      // Opening Brand only asks for its file list; nothing is approved.
      expect(
        fetch.mock.calls.filter(([url, init]) => init?.method === 'POST' && url !== '/api/save'),
      ).toHaveLength(0);
      // The product's own Soft card comes after the three offered starters.
      const pick = screen.getAllByRole('button', { name: 'Start from this one' })[3];
      if (!pick) throw new Error('missing direction button');
      fireEvent.click(pick);
      expect(screen.getByRole('heading', { name: 'Product from disk' })).toBeTruthy();
      expect(screen.getByText('Starts from Soft')).toBeTruthy();
      expect(
        screen.getByText(
          'Reading your development level; the studio checks again in a moment. More autonomy still waits for a successful save.',
        ),
      ).toBeTruthy();
      expect(
        (screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement).disabled,
      ).toBe(true);
      await waitFor(() =>
        expect(
          (screen.getByRole('button', { name: 'Approve the brand' }) as HTMLButtonElement).disabled,
        ).toBe(false),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Approve the brand' }));
      await waitFor(() =>
        expect(fetch).toHaveBeenCalledWith(
          '/api/approve',
          expect.objectContaining({
            method: 'POST',
            body: '{"kind":"brand","direction":"soft","fingerprint":"card-fingerprint"}',
            headers: expect.objectContaining({ 'x-ape-token': 'local' }),
          }),
        ),
      );
      await screen.findByText('Approved by owner@example.test');
      expect(
        screen.getByText(
          'Reading your development level; the studio checks again in a moment. More autonomy still waits for a successful save.',
        ),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Approve the brand' })).toBeNull();
    },
  );
});
