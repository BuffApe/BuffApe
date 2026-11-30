import { createHash } from 'node:crypto';
// The loop's pages, one view each, drawn from the playground's Notes sample: every moment renders in
// English and Spanish with every string found, and under en-XA with no plain English left over.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { readableText } from '../../../test/helpers.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { AgentsPage } from './AgentsPage.tsx';
import { BrandPage } from './BrandPage.tsx';
import { BriefPage } from './BriefPage.tsx';
import { FullScreen } from './FullScreen.tsx';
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
    // Re-baselined when the choice cards moved onto the card surface (the studio's places look).
    expect(hashes).toEqual([
      '2f350b654bbd01bd68dd3066f3f0a402de43db820f5e8b7aad321fa9cf358f3e',
      '42b3ee915368bae39c243f2f7740954f37e2e020357c3ea4a526969b4bfdab54',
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
    expect(screen.getAllByRole('combobox').length).toBe(6);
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
      { id: 'cursor', name: 'Cursor', by: 'Anysphere', state: 'signin' as const },
    ];
    renderIn(<AgentsPage sample={{ ...sample, agents, contained: true }} onSet={() => {}} />);
    const planning = screen.getByRole('combobox', { name: 'Planning a change' });
    for (const name of ['Claude Code', 'Codex', 'OpenCode'])
      expect(within(planning).getByRole('option', { name })).toBeTruthy();
    // An agent that still needs a sign-in stays a choice for later, as on the person's own computer.
    expect(within(planning).getByRole('option', { name: /Cursor/ })).toBeTruthy();
    for (const name of ['Codex', 'OpenCode']) {
      const entry = screen.getByText(name, { selector: 'strong' }).closest('li') as HTMLElement;
      expect(within(entry).getByRole('button', { name: 'Make default' })).toBeTruthy();
    }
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

  it('full screen plans a change from the marks the person made', () => {
    renderIn(<FullScreen sample={sample} moment="fs-change" />);
    expect(screen.getByRole('heading', { name: 'Plan a change' })).toBeTruthy();
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(3);
    expect(screen.getByText('Prototype: you approve')).toBeTruthy();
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
