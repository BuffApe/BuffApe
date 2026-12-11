import { createHash } from 'node:crypto';
// The loop's pages, one view each, drawn from the playground's Notes sample: every moment renders in
// English and Spanish with every string found, and under en-XA with no plain English left over.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { readableText } from '../../../test/helpers.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { AgentsPage } from './AgentsPage.tsx';
import { BrandPage } from './BrandPage.tsx';
import { BriefPage } from './BriefPage.tsx';
import { JourneysPage } from './JourneysPage.tsx';
import { PlanPage } from './PlanPage.tsx';
import { PrototypePage } from './PrototypePage.tsx';
import { StudioLoop } from './StudioLoop.tsx';
import { LOOP_MOMENTS } from './types.ts';

const sample = studioSample;

const renderIn = (ui: React.ReactElement, locale = 'en') => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], pseudo: true, locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
};

/** A string that skipped the catalog shows as its own key. */
const missing = (root: Element) =>
  readableText(root).filter((t) => /studio\.(loop|frame)\./.test(t));

describe('the loop’s pages', () => {
  it('keeps the approved D2 Brief and Journeys structure in English and Spanish', () => {
    const hashes = ['en', 'es'].map((locale) => {
      const { container, unmount } = renderIn(
        <>
          <BriefPage sample={sample} level="guide" />
          <JourneysPage sample={sample} />
        </>,
        locale,
      );
      const ids = new Map<string, string>();
      const markup = container.innerHTML
        .replace(/>[^<]+</g, '><')
        .replace(/_[rR]_[a-z0-9]+_/g, (id) => {
          if (!ids.has(id)) ids.set(id, `react-id-${ids.size}`);
          return ids.get(id) ?? id;
        });
      const hash = createHash('sha256').update(markup).digest('hex');
      unmount();
      return hash;
    });
    // Re-baselined when one "Your turn" card replaced the header's Next and the save column (S1T).
    expect(hashes).toEqual([
      'c206ad2a12572eb8bcd30f0175b2f514048c4d26896c7bcf11aa4a1020f6fdb1',
      'a080cf4ac36ea818468a7fa7a9b38fe4c10436b94850d5d93a8dc3a9b0303777',
    ]);
  });

  it.each(['en', 'es'])(
    'U13 gives the D2 Brief and Journeys disabled controls reasons in %s',
    (locale) => {
      const { container } = renderIn(
        <>
          <BriefPage sample={sample} level="guide" />
          <JourneysPage sample={sample} />
        </>,
        locale,
      );
      for (const button of container.querySelectorAll('button:disabled')) {
        const id = button.getAttribute('aria-describedby');
        expect(id, button.textContent ?? '').toBeTruthy();
        expect(document.getElementById(id ?? '')?.textContent).toBeTruthy();
      }
      expect(missing(container)).toEqual([]);
    },
  );

  it('agents lists the jobs and who holds each', () => {
    renderIn(<AgentsPage sample={sample} />);
    expect(screen.getAllByText('Final validation').length).toBeGreaterThan(0);
    // Six jobs, and "Add an agent".
    expect(screen.getAllByRole('combobox').length).toBe(7);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('agents shows its tabs only when it can switch them', () => {
    renderIn(<AgentsPage sample={sample} onTab={() => {}} />);
    expect(screen.getByRole('tab', { name: 'Who does what' })).toBeTruthy();
  });

  it.each(['claude', 'codex', 'opencode'])(
    'bounds planning and loop choices with %s as default',
    (defaultId) => {
      const agents = [
        { id: 'claude', name: 'Claude Code', by: 'Anthropic' },
        { id: 'codex', name: 'Codex', by: 'OpenAI' },
        { id: 'opencode', name: 'OpenCode', by: 'Anomaly' },
      ].map((a) => ({
        ...a,
        state: 'ready' as const,
        ...(a.id === defaultId ? { job: 'default' as const } : {}),
      }));
      renderIn(<AgentsPage sample={{ ...sample, agents, contained: false }} onSet={() => {}} />);
      const planning = screen.getByRole('combobox', { name: 'Planning a change' });
      expect(within(planning).queryByRole('option', { name: /OpenCode/ })).toBeNull();
      expect(within(planning).getByRole('option', { name: 'Claude Code' })).toBeTruthy();
      expect(within(planning).queryByRole('option', { name: /Codex/ })).toBeNull();
      const design = screen.getByRole('combobox', { name: 'Design and prototype' });
      expect(within(design).getByRole('option', { name: 'OpenCode' })).toBeTruthy();
      const codex = screen.getByText('Codex', { selector: 'strong' }).closest('li') as HTMLElement;
      expect(within(codex).queryByRole('button', { name: 'Make default' })).toBeNull();
      expect(within(design).getByRole('option', { name: 'Codex' })).toBeTruthy();
      const entry = screen
        .getByText('OpenCode', { selector: 'strong' })
        .closest('li') as HTMLElement;
      expect(within(entry).queryByRole('button', { name: 'Make default' })).toBeNull();
    },
  );

  it('offers every ready agent for contained planning and loop work', () => {
    const agents = [
      {
        id: 'claude',
        name: 'Claude Code',
        by: 'Anthropic',
        state: 'ready' as const,
        job: 'default' as const,
      },
      { id: 'codex', name: 'Codex', by: 'OpenAI', state: 'ready' as const },
      { id: 'opencode', name: 'OpenCode', by: 'Anomaly', state: 'ready' as const },
      { id: 'vibe', name: 'Mistral Vibe', by: 'Mistral AI', state: 'signin' as const },
    ];
    renderIn(<AgentsPage sample={{ ...sample, agents, contained: true }} onSet={() => {}} />);
    const planning = screen.getByRole('combobox', { name: 'Planning a change' });
    for (const name of ['Claude Code', 'Codex', 'OpenCode'])
      expect(within(planning).getByRole('option', { name })).toBeTruthy();
    // An agent that still needs a sign-in stays a choice for later, as on the person's own computer.
    expect(within(planning).getByRole('option', { name: /Mistral Vibe/ })).toBeTruthy();
    for (const name of ['Codex', 'OpenCode']) {
      const entry = screen.getByText(name, { selector: 'strong' }).closest('li') as HTMLElement;
      expect(within(entry).getByRole('button', { name: 'Make default' })).toBeTruthy();
    }
  });

  it('lists the direct agents and the added ones, adds from one choice and removes', () => {
    const agents = [
      {
        id: 'claude',
        name: 'Claude Code',
        by: 'Anthropic',
        state: 'ready' as const,
        job: 'default' as const,
      },
      { id: 'codex', name: 'Codex', by: 'OpenAI', state: 'missing' as const },
      { id: 'opencode', name: 'OpenCode', by: 'Anomaly', state: 'ready' as const },
      {
        id: 'goose',
        name: 'Goose',
        by: 'Block',
        state: 'ready' as const,
        label: 'acp' as const,
        asks: 'reliably' as const,
        added: true,
        unfenced: true,
      },
    ];
    const calls: [string, boolean][] = [];
    renderIn(
      <AgentsPage
        sample={{ ...sample, agents }}
        onSet={() => {}}
        onHelp={() => {}}
        onAdd={(id, on) => {
          calls.push([id, on]);
        }}
      />,
    );
    const codex = screen.getByText('Codex', { selector: 'strong' }).closest('li') as HTMLElement;
    expect(within(codex).getByText('Not installed')).toBeTruthy();
    expect(within(codex).getByRole('button', { name: 'How to install' })).toBeTruthy();
    const goose = screen.getByText('Goose', { selector: 'strong' }).closest('li') as HTMLElement;
    expect(within(goose).getByText('Works over ACP, not tested by us')).toBeTruthy();
    within(goose).getByRole('button', { name: 'Remove' }).click();
    // The added agent takes a job; the .env sentence shows once one is added.
    const coding = screen.getByRole('combobox', { name: 'Coding' });
    expect(within(coding).getByRole('option', { name: 'Goose' })).toBeTruthy();
    expect(screen.getAllByText(/can read this project’s development secrets/)).toHaveLength(1);
    // The other 16 (Goose is listed), sorted by how they ask, then by name.
    const add = screen.getByRole('combobox', { name: 'Add an agent' });
    const options = within(add)
      .getAllByRole('option')
      .slice(1)
      .map((o) => o.textContent ?? '');
    expect(options).toHaveLength(16);
    expect(options.some((o) => o.startsWith('Goose'))).toBe(false);
    const grade = (o: string) =>
      ['Asks before acting', 'Mostly asks', 'May act without'].findIndex((g) => o.includes(g));
    expect(options.map(grade)).toEqual([...options.map(grade)].sort());
    // Within a grade, by name.
    const named = options.map((o) => [grade(o), o.split(' · ')[0] ?? ''] as const);
    const sorted = [...named].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1], 'en'));
    expect(named).toEqual(sorted);
    expect(options.every((o) => /Tested by us|not tested by us/.test(o))).toBe(true);
    // A community adapter says so in place of its maker.
    expect(options.find((o) => o.startsWith('Amp ·'))).toMatch(/^Amp · community adapter · /);
    expect(options.find((o) => o.startsWith('Goose') || o.startsWith('Cline'))).not.toMatch(
      /community/,
    );
    // Choosing alone adds nothing; Add adds the one chosen.
    const button = screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(add, { target: { value: 'amp' } });
    expect(calls).toEqual([['goose', false]]);
    fireEvent.click(button);
    expect(calls).toEqual([
      ['goose', false],
      ['amp', true],
    ]);
  });

  it('gives the row buttons and Add a 44 px target at phone width only', () => {
    const agents = [
      {
        id: 'claude',
        name: 'Claude Code',
        by: 'Anthropic',
        state: 'ready' as const,
        job: 'default' as const,
      },
      { id: 'codex', name: 'Codex', by: 'OpenAI', state: 'missing' as const },
      { id: 'opencode', name: 'OpenCode', by: 'Anomaly', state: 'signin' as const },
      { id: 'qwen', name: 'Qwen Code', by: 'Alibaba', state: 'old' as const, added: true },
    ];
    const names = ['How to install', 'Sign in', 'How to update', 'Remove', 'Add'];
    const heights = () =>
      names.map((name) => (screen.getByRole('button', { name }) as HTMLElement).style.minHeight);
    const page = <AgentsPage sample={{ ...sample, agents }} onSet={() => {}} onAdd={() => {}} />;
    const { unmount } = renderIn(page);
    expect(heights().every((h) => h !== 'var(--target)')).toBe(true);
    unmount();
    const before = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof globalThis.matchMedia;
    try {
      renderIn(page);
      expect(heights()).toEqual(names.map(() => 'var(--target)'));
    } finally {
      globalThis.matchMedia = before;
    }
  });

  it('shows no .env sentence before an agent is added, and shows it for an added default', () => {
    const { unmount } = renderIn(<AgentsPage sample={sample} onSet={() => {}} />);
    expect(screen.queryByText(/can read this project’s development secrets/)).toBeNull();
    unmount();
    const agents = [
      ...sample.agents.map(({ job: _job, ...a }) => a),
      {
        id: 'goose',
        name: 'Goose',
        by: 'Block',
        state: 'ready' as const,
        job: 'default' as const,
        added: true,
        unfenced: true,
      },
    ];
    renderIn(<AgentsPage sample={{ ...sample, agents }} onSet={() => {}} />);
    expect(screen.getAllByText(/can read this project’s development secrets/)).toHaveLength(1);
  });

  it('the brief shows the questions open, and answered on Auto', () => {
    const { unmount } = renderIn(<BriefPage sample={sample} level="guide" />);
    expect(screen.getByText('How long may a note be?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose for me' })).toBeTruthy();
    unmount();
    renderIn(<BriefPage sample={sample} level="auto" />);
    expect(screen.getByText('Chosen for you')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose for me' })).toBeNull();
  });

  it('the plan counts its milestones and changes, and seals the money', () => {
    renderIn(<PlanPage sample={sample} />);
    expect(screen.getByRole('heading', { name: '3 milestones, 8 changes' })).toBeTruthy();
    expect(screen.getAllByText('Money: a person approves').length).toBeGreaterThan(0);
  });

  it('the brand offers three directions, then one to approve', () => {
    const { unmount } = renderIn(<BrandPage sample={sample} level="guide" />);
    expect(screen.getAllByRole('button', { name: 'Start from this one' })).toHaveLength(3);
    unmount();
    renderIn(<BrandPage sample={sample} level="guide" picked="warm" />);
    expect(screen.getByRole('button', { name: 'Approve the brand' })).toBeTruthy();
    expect(
      screen.getByText(
        'Your agent proposes a choice and waits for a person’s OK. Choose for me delegates this one choice.',
      ),
    ).toBeTruthy();
  });

  it('the journeys are per role, with a tab for each', () => {
    renderIn(<JourneysPage sample={sample} />);
    expect(screen.getByRole('heading', { name: '8 journeys, 2 roles' })).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });

  it('the prototype keeps the approval the person’s, and records it once given', () => {
    const { unmount } = renderIn(<PrototypePage sample={sample} moment="proto-v1" />);
    expect(screen.getByRole('button', { name: 'Approve v1' })).toBeTruthy();
    expect(
      screen.getByText(
        'Your agent proposes a choice and waits for a person’s OK. Choose for me delegates this one choice.',
      ),
    ).toBeTruthy();
    unmount();
    renderIn(<PrototypePage sample={sample} moment="approved" />);
    expect(screen.queryByRole('button', { name: /^Approve v/ })).toBeNull();
    expect(screen.getByText('C-003 v2 is the version the build must match')).toBeTruthy();
  });

  it('a lane behind Main says what moved and offers Catch up', () => {
    renderIn(<PrototypePage sample={sample} moment="proto-drift" />);
    expect(screen.getByRole('button', { name: 'Catch up' })).toBeTruthy();
    expect(screen.getByText(/Main moved on by 2/)).toBeTruthy();
  });
});

describe.each(LOOP_MOMENTS)('the moment %s', (moment) => {
  it('draws in English and Spanish with every string found', () => {
    for (const locale of ['en', 'es']) {
      const { container, unmount } = renderIn(
        <StudioLoop moment={moment} sample={sample} layout="wide" appUrl="http://app.test" />,
        locale,
      );
      expect(container.querySelector('main, section')).toBeTruthy();
      expect(missing(container)).toEqual([]);
      unmount();
    }
  });

  it('draws without an app address: the apps are empty places, not broken frames', () => {
    const { container } = renderIn(<StudioLoop moment={moment} sample={sample} layout="wide" />);
    // The console runs beside the page and needs no address; the web app does.
    const web = [...container.querySelectorAll('iframe')].filter((f) =>
      f.getAttribute('src')?.startsWith('http'),
    );
    expect(web).toHaveLength(0);
  });
});
