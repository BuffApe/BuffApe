import type { HostPartSources, StudioState, Viewer } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioLater } from '../../../../../apps/playground/prototype/studio-later-sample.ts';
import { studioSample } from '../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { HostRailEntries } from '../studio/frame/HostRailEntries.tsx';
import { HostSide } from '../studio/frame/HostSide.tsx';
import { PrototypeFrameNarrow } from '../studio/frame/layout.ts';
import { HostPage, Place } from '../studio/frame/Place.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import { StudioLoop } from '../studio/loop/StudioLoop.tsx';
import { StudioLater } from '../studio/work/StudioLater.tsx';
import { loadHostPart } from './host-part-loader.ts';
import { StudioHostParts } from './host-parts.tsx';
import { type HostParts, StudioPlaces } from './places.ts';

vi.mock('./host-part-loader.ts', () => ({ loadHostPart: vi.fn() }));
const load = vi.mocked(loadHostPart);
afterEach(() => vi.resetAllMocks());

const viewer: Viewer = { name: 'Rae', role: 'reviewer', rights: ['comment'] };
const state: StudioState = {
  viewer,
  product: { name: 'Example', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};
const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
const words = (ui: ReactNode) => <I18nProvider translator={translator}>{ui}</I18nProvider>;
const server = { name: 'Production', host: 'notes.example', version: '1.0.2', state: 'ok' };

function Hosted({
  sources,
  subjects,
}: {
  sources: HostPartSources;
  subjects: { side: unknown; release: unknown; server: unknown };
}) {
  return words(
    <StudioHostParts state={state} page="agents" sources={sources}>
      <Place id="side:prototype" subject={subjects.side} />
      <Place id="approve:release" subject={subjects.release} />
      <Place id="card:server" passed={subjects.server} subject={subjects.server} />
      <Place id="top.end" />
    </StudioHostParts>,
  );
}

describe('a host module at a place with a subject', () => {
  const sources = {
    'side:prototype': '/side.js',
    'approve:release': '/release.js',
    'card:server': '/server.js',
    'top.end': '/machine.js',
    label: 'Harbor Studio',
  };
  const subjects = {
    side: { change: 'C-003', version: 'v5' },
    release: { release: '1.4.0' },
    server: { ...server, onClick: () => 'never passed' },
  };

  it('gets the viewer and the subject as plain JSON; a place without one gets two arguments', async () => {
    const mount = vi.fn((element: HTMLElement, _viewer: Viewer, subject?: unknown) => {
      element.textContent = JSON.stringify(subject ?? null);
    });
    load.mockResolvedValue({ mount });
    render(<Hosted sources={sources} subjects={subjects} />);
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(4));
    const calls = Object.fromEntries(
      mount.mock.calls.map((call, index) => [load.mock.calls[index]?.[0], call]),
    );
    expect(calls['/side.js']?.slice(1)).toEqual([viewer, { change: 'C-003', version: 'v5' }]);
    expect(calls['/release.js']?.slice(1)).toEqual([viewer, { release: '1.4.0' }]);
    // The card's function never reaches the module: the subject is JSON, not the studio's object.
    expect(calls['/server.js']?.[2]).toStrictEqual(server);
    expect(calls['/machine.js']).toHaveLength(2);
    // The host's label badges the modules inside the studio's own cards, not the one beside a prototype.
    const badged = [...document.querySelectorAll('[data-host-part]')]
      .filter((el) => el.textContent?.startsWith('Harbor Studio'))
      .map((el) => el.closest('[data-studio-place]')?.getAttribute('data-studio-place'));
    expect(badged).toEqual(['approve:release', 'card:server']);
  });

  it('remounts only the place whose subject changed, and keeps every mount through an unchanged poll', async () => {
    const cleanups: string[] = [];
    const mount = vi.fn((_element: HTMLElement, _viewer: Viewer, subject?: unknown) => () => {
      cleanups.push(JSON.stringify(subject));
    });
    load.mockResolvedValue({ mount });
    const ui = render(<Hosted sources={sources} subjects={subjects} />);
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(4));
    // A poll draws equal subjects as new objects.
    ui.rerender(<Hosted sources={sources} subjects={structuredClone({ ...subjects, server })} />);
    await act(async () => {});
    expect(mount).toHaveBeenCalledTimes(4);
    expect(cleanups).toEqual([]);
    ui.rerender(
      <Hosted
        sources={sources}
        subjects={{ ...subjects, server, side: { change: 'C-003', version: 'v6' } }}
      />,
    );
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(5));
    expect(mount.mock.calls[4]?.[2]).toEqual({ change: 'C-003', version: 'v6' });
    expect(cleanups).toEqual([JSON.stringify({ change: 'C-003', version: 'v5' })]);
  });

  it('gives old React parts the same subject third, after the value they always had', () => {
    const draw = vi.fn(() => null);
    const parts: HostParts = { 'approve:release': [{ id: 'notes', draw }] };
    render(
      words(
        <StudioPlaces state={state} parts={parts} page="release">
          <StudioLater moment="release" sample={studioLater} layout="wide" />
        </StudioPlaces>,
      ),
    );
    expect(draw).toHaveBeenCalledWith(state, undefined, { release: studioLater.release.version });
  });
});

describe('host rail entries', () => {
  it('draw as rail rows under the host name and open their module on the page place', async () => {
    const mount = vi.fn((element: HTMLElement) => {
      element.textContent = 'Team page';
    });
    load.mockResolvedValue({ mount });
    render(
      words(
        <StudioHostParts
          state={state}
          page="agents"
          sources={{
            label: 'Harbor Studio',
            rail: [
              { id: 'team', label: 'Team', source: '/team.js', icon: 'users' },
              { id: 'machine', label: 'Machine', source: '/machine.js', icon: 'not-an-icon' },
            ],
          }}
        >
          <Place id="page" />
          <HostRailEntries collapsed={false} />
          <HostPage>
            <p>Studio page</p>
          </HostPage>
        </StudioHostParts>,
      ),
    );
    expect(screen.getByText('Harbor Studio')).toBeTruthy();
    // No page links or badges: the entries are the rail's own rows.
    expect(document.querySelector('[data-studio-place="page"]')).toBeNull();
    expect(load).not.toHaveBeenCalled();
    const team = screen.getByRole('button', { name: 'Team' });
    fireEvent.click(team);
    expect(team.getAttribute('aria-current')).toBe('page');
    await screen.findByText('Team page');
    expect(screen.queryByText('Studio page')).toBeNull();
    expect(load).toHaveBeenCalledWith('/team.js');
    expect(mount.mock.calls[0]).toHaveLength(2);
  });
});

describe('a host side panel beside the prototype', () => {
  const parts: HostParts = {
    'side:prototype': [{ id: 'reviewers', label: 'Harbor Studio', draw: () => <p>Reviewers</p> }],
  };
  const side = (narrow: boolean) =>
    words(
      <PrototypeFrameNarrow.Provider value={narrow}>
        <StudioPlaces state={state} parts={parts} page="prototype">
          <HostSide subject={{ change: 'C-003', version: 'v5' }}>
            <p>Preview</p>
          </HostSide>
        </StudioPlaces>
      </PrototypeFrameNarrow.Provider>,
    );

  it('sits beside the preview on a wide screen', () => {
    render(side(false));
    expect(document.querySelector('[data-host-side="beside"] aside')?.textContent).toContain(
      'Reviewers',
    );
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('folds into a tab named with the host label on a phone, keeping the preview first', () => {
    render(side(true));
    const tab = screen.getByRole('tab', { name: 'Harbor Studio' });
    expect(screen.getByRole('tab', { name: 'Prototype' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByText('Reviewers').closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(
      true,
    );
    fireEvent.click(tab);
    expect(screen.getByText('Reviewers').closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(
      false,
    );
    expect(screen.getByText('Preview')).toBeTruthy();
  });

  it("names a module's phone tab with the host label when the host has no rail entries", () => {
    load.mockReturnValue(new Promise(() => {}));
    render(
      words(
        <PrototypeFrameNarrow.Provider value>
          <StudioHostParts
            state={state}
            page="prototype"
            sources={{ label: 'Harbor Studio', 'side:prototype': '/p.js' }}
          >
            <HostSide subject={{ change: 'C-003', version: 'v5' }}>
              <p>Preview</p>
            </HostSide>
          </StudioHostParts>
        </PrototypeFrameNarrow.Provider>,
      ),
    );
    expect(screen.getByRole('tab', { name: 'Harbor Studio' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'More' })).toBeNull();
    expect(document.querySelector('[data-host-rail]')).toBeNull();
  });
});

describe('a host that passes nothing new', () => {
  it.each([
    ['servers', <StudioLater key="s" moment="servers" sample={studioLater} layout="wide" />],
    ['release', <StudioLater key="r" moment="release" sample={studioLater} layout="wide" />],
    ['prototype', <StudioLoop key="p" moment="proto-v1" sample={studioSample} layout="wide" />],
  ])('draws the same %s page as a studio with no host', (_name, page) => {
    // React's generated ids count up across renders; everything else must match exactly.
    const html = (el: HTMLElement) =>
      el.innerHTML.replace(/«r[0-9a-z]+»|:r[0-9a-z]+:|_r_[0-9a-z]+_/g, 'id');
    const first = render(words(page));
    const bare = html(first.container);
    first.unmount();
    for (const sources of [undefined, {}]) {
      const { container, unmount } = render(
        words(
          <StudioHostParts state={state} page="agents" sources={sources}>
            {page}
          </StudioHostParts>,
        ),
      );
      expect(html(container)).toBe(bare);
      unmount();
    }
    expect(load).not.toHaveBeenCalled();
  });
});
