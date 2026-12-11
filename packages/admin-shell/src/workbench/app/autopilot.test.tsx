import type { AutoChoice } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { studioCatalog } from '../studio/i18n/index.ts';
import { AutoChoices } from '../studio/loop/AutoChoices.tsx';
import { BrandApprovalCard } from '../studio/loop/BrandApproval.tsx';
import { ApprovalRecord } from '../studio/loop/ProtoCompare.tsx';
import { ServedBrand } from '../studio/loop/ServedBrand.tsx';
import type { StudioActions } from './actions.ts';
import { useStudioPage } from './frame.ts';
import { openPrototype, protoSample, protoView } from './prototype.ts';
import { loopFacts } from './test/loop-fixture.tsx';

const commit = 'a'.repeat(40);
const choice: AutoChoice = {
  step: 'brief',
  agent: 'codex',
  by: 'person@example.test',
  at: '2026-11-06T12:00:00.000Z',
  commit,
};
const viewer = { name: 'Person', email: choice.by, role: 'owner', rights: 'all' as const };
const wrap =
  (locale = 'en') =>
  ({ children }: { children: ReactNode }) => (
    <I18nProvider translator={createI18n({ catalogs: [studioCatalog], locale })}>
      {children}
    </I18nProvider>
  );
afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it.each(['en', 'es'])('shows an agent choice and actually offers Change in %s', (locale) => {
  const change = vi.fn();
  render(<AutoChoices choices={[choice]} page="brief" onChange={change} viewer={viewer} />, {
    wrapper: wrap(locale),
  });
  expect(
    screen.getByText(locale === 'en' ? 'Chosen by Codex for you' : 'Elegido por Codex para ti'),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Change' : 'Cambiar' }));
  expect(change).toHaveBeenCalledWith(choice);
});

it('shows the exact merge commit’s selectable revert and adds no revert button or request', () => {
  const merge = {
    ...choice,
    step: 'merge' as const,
    change: 'C-001',
    revert: `git revert -m 1 ${commit}`,
  };
  const change = vi.fn();
  render(<AutoChoices choices={[merge]} page="work" onChange={change} />, { wrapper: wrap() });
  expect(screen.getByText(merge.revert).style.userSelect).toBe('all');
  expect(screen.queryByRole('button')).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it('does not call another hosted person’s choice the current viewer’s', () => {
  render(
    <AutoChoices
      choices={[choice]}
      page="brief"
      viewer={{ name: 'Other', email: 'other@example.test', role: 'reviewer', rights: [] }}
    />,
    { wrapper: wrap() },
  );
  expect(screen.getByText('Chosen by Codex for person@example.test')).toBeTruthy();
  expect(screen.queryByText('Chosen by Codex for you')).toBeNull();
});

it('attributes the brand to its actual agent and lets the person request a replacement', () => {
  const change = vi.fn();
  render(
    <BrandApprovalCard
      approval={{
        name: choice.by,
        agent: choice.agent,
        forYou: true,
        at: choice.at,
        direction: 'Neutral',
        commit,
      }}
      onChange={change}
    />,
    { wrapper: wrap() },
  );
  expect(screen.getByText('Chosen by Codex for you')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  expect(change).toHaveBeenCalledOnce();
});

it('keeps a person’s own approval label and offers no agent override for it', () => {
  render(
    <BrandApprovalCard
      approval={{ name: 'Person', at: choice.at, direction: 'Neutral', commit }}
      onChange={vi.fn()}
    />,
    { wrapper: wrap() },
  );
  expect(screen.getByText('Approved by Person')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it.each(['brief', 'brand', 'journeys', 'structure', 'prototype', 'merge'] as const)(
  'reopens %s from saved facts on a new session',
  (step) => {
    const state = loopFacts();
    state.work = { worktrees: [], clashes: [], merging: null, autopilot: [{ ...choice, step }] };
    const { result } = renderHook(() => useStudioPage(state));
    expect(result.current.page).toBe(step === 'merge' ? 'work' : step);
  },
);

it('respects the person’s addressed screen instead of replacing it on a poll', () => {
  window.history.replaceState(null, '', '/#/agents');
  const state = loopFacts();
  state.work = { worktrees: [], clashes: [], merging: null, autopilot: [choice] };
  const { result } = renderHook(() => useStudioPage(state));
  expect(result.current.page).toBe('agents');
});

it('restores the saved prototype version and screen and preserves its signature attribution', () => {
  const state = loopFacts();
  state.viewer = viewer;
  state.product.branch = 'main';
  const record = state.versions?.[0];
  if (!record) throw new Error('fixture');
  record.approved = {
    version: 1,
    approval: {
      kind: 'prototype',
      signatures: [
        {
          by: choice.by,
          agent: choice.agent,
          at: choice.at,
          commit,
          fingerprint: 'report:data:design',
        },
      ],
    },
  };
  state.work = {
    worktrees: [],
    clashes: [],
    merging: null,
    autopilot: [
      { ...choice, step: 'prototype', change: record.change, version: 1, screen: 'notes-editor' },
    ],
  };
  expect(openPrototype(state)).toBe(record.change);
  expect(protoView(state, record.change, {}).version).toBe('v1');
  const sample = protoSample(state, record.change);
  expect(sample.proto.scenes.app).toBe('notes-editor');
  expect(sample.proto.approved.agent).toBe('codex');
  render(<ApprovalRecord proto={sample.proto} version="v1" />, { wrapper: wrap() });
  expect(screen.getByText('Chosen by Codex for you')).toBeTruthy();
  expect(protoView(state, record.change, { version: 2 }).version).toBe('v2');
});

it.each(['brief', 'brand', 'prototype'] as const)(
  'names Alice for a hosted name-only Bob on the %s choice',
  (page) => {
    const state = loopFacts();
    state.viewer = { name: 'Bob', role: 'viewer', rights: [] };
    if (page === 'brief') {
      render(<AutoChoices choices={[choice]} page="brief" viewer={state.viewer} />, {
        wrapper: wrap(),
      });
    } else if (page === 'brand') {
      const approval = state.plan?.brand;
      if (!approval) throw new Error('fixture');
      approval.signatures[0] = { ...choice, fingerprint: `neutral:${'1'.repeat(64)}` };
      render(<ServedBrand state={state} actions={{ run: vi.fn() } as unknown as StudioActions} />, {
        wrapper: wrap(),
      });
    } else {
      const approval = state.versions?.[0]?.approved?.approval;
      if (!approval) throw new Error('fixture');
      approval.signatures[0] = {
        ...choice,
        fingerprint: 'report:data:design',
      };
      render(<ApprovalRecord proto={protoSample(state, 'C-001').proto} version="v2" />, {
        wrapper: wrap(),
      });
    }
    expect(screen.getByText(`Chosen by Codex for ${choice.by}`)).toBeTruthy();
    expect(screen.queryByText('Chosen by Codex for you')).toBeNull();
  },
);

// A local studio (ape ui): the server names the viewer by the repository's Git user.email and
// user.name, and a choice made for them records that email as `by`. A teammate's committed choice
// names the teammate on every machine.
it.each(
  (['brief', 'brand', 'prototype'] as const).flatMap((page) => [
    [page, choice.by, 'Chosen by Codex for you'],
    [page, 'teammate@example.test', 'Chosen by Codex for teammate@example.test'],
  ]),
)('on a local studio, the %s choice by %s reads "%s"', (page, by, shown) => {
  const state = loopFacts();
  state.viewer = { name: 'Person', email: choice.by, role: 'owner', rights: 'all', own: true };
  const made = { ...choice, by };
  if (page === 'brief') {
    render(<AutoChoices choices={[made]} page="brief" viewer={state.viewer} />, {
      wrapper: wrap(),
    });
  } else if (page === 'brand') {
    const approval = state.plan?.brand;
    if (!approval) throw new Error('fixture');
    approval.signatures[0] = { ...made, fingerprint: `neutral:${'1'.repeat(64)}` };
    render(<ServedBrand state={state} actions={{ run: vi.fn() } as unknown as StudioActions} />, {
      wrapper: wrap(),
    });
  } else {
    const approval = state.versions?.[0]?.approved?.approval;
    if (!approval) throw new Error('fixture');
    approval.signatures[0] = { ...made, fingerprint: 'report:data:design' };
    render(<ApprovalRecord proto={protoSample(state, 'C-001').proto} version="v2" />, {
      wrapper: wrap(),
    });
  }
  expect(screen.getByText(shown)).toBeTruthy();
  expect(screen.queryByText(/Chosen by codex/)).toBeNull();
});

it('shows an agent the studio does not know by its recorded id', () => {
  render(<AutoChoices choices={[{ ...choice, agent: 'other' }]} page="brief" viewer={viewer} />, {
    wrapper: wrap(),
  });
  expect(screen.getByText('Chosen by other for you')).toBeTruthy();
});

it('requires a matching identity, including a matching name when no email exists', () => {
  const { rerender } = render(<AutoChoices choices={[choice]} page="brief" />, { wrapper: wrap() });
  expect(screen.queryByText('Chosen by Codex for you')).toBeNull();
  rerender(
    <AutoChoices
      choices={[{ ...choice, by: 'Bob' }]}
      page="brief"
      viewer={{ name: 'Bob', role: 'viewer', rights: [] }}
    />,
  );
  expect(screen.getByText('Chosen by Codex for you')).toBeTruthy();
});

it('preserves the Spanish accents in the Autopilot instructions', () => {
  const t = createI18n({ catalogs: [studioCatalog] });
  expect(t.t('es', 'studio.auto.undo')).toBe(
    'Copia este comando para deshacer la integraci\u00f3n:',
  );
  expect(t.t('es', 'studio.auto.changeRequest', { step: 'Brief' })).toBe(
    'Cambia la decisi\u00f3n de Brief que tomaste por m\u00ed.',
  );
});
