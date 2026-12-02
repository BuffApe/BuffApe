// The new host places drawn in the real studio frame: rail entries opening a host page, a panel
// beside the prototype (a tab on a phone), a block at the release approval and on server cards, and
// the whole studio in a host's theme. The parts are what the host's modules would draw.
import { useT } from '@buffcore/i18n/react';
import { toCss } from '@buffcore/tokens';
import type { ReactNode } from 'react';
import { LevelChoiceContext } from '../../../packages/admin-shell/src/workbench/app/level-choice.tsx';
import { StudioPlaces } from '../../../packages/admin-shell/src/workbench/app/places.ts';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { LivePage } from '../../../packages/admin-shell/src/workbench/studio/run/LivePage.tsx';
import { ReleasePage } from '../../../packages/admin-shell/src/workbench/studio/run/ReleasePage.tsx';
import type {
  StudioPage,
  StudioRail,
} from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import type { StudioHostMoreProps } from './studio-host-more-data.ts';
import { hostMoreParts } from './studio-host-more-parts.tsx';
import { harborTheme } from './studio-host-theme.ts';
import { studioSample } from './studio-sample.ts';
import { ScenePage } from './studio-simple-view.tsx';

const tap = () => {};
// `:root` first, so the host's tokens win over the page's own `:root [data-mode]` rules.
const hostCss = toCss(harborTheme, { selector: ':root [data-host-theme]' });

const PAGES: Record<StudioHostMoreProps['moment'], StudioPage> = {
  rail: 'agents',
  side: 'prototype',
  release: 'release',
  server: 'live',
  'theme-host': 'prototype',
  'theme-default': 'prototype',
};

export function StudioHostMore(props: StudioHostMoreProps) {
  const { moment, host, later, simple, product, agent, talk } = props;
  const t = useT();
  const dark = useDarkMode();
  const page = PAGES[moment];
  const rail: StudioRail =
    page === 'prototype'
      ? { form: 'loop', stage: 'prototype' }
      : { form: 'places', ...(page === 'release' && { marks: { release: { count: 1 } } }) };
  const frame = (
    <LevelChoiceContext
      value={{ proposed: 'guide', committed: 'guide', effective: 'guide', status: 'saved' }}
    >
      <StudioPlaces
        state={{
          product,
          agents: { file: null, found: [] },
          stack: { state: 'stopped', app: '', admin: '', api: '' },
          runs: {},
          seeds: [],
        }}
        parts={hostMoreParts(props)}
        rail={{
          label: host.label,
          entries: host.rail.map(({ id, label, icon }) => ({ id: `rail:${id}`, label, icon })),
        }}
        page={page}
        opened={moment === 'rail' ? { place: 'page', id: 'rail:team' } : undefined}
      >
        <StudioFrame
          product={{ ...studioSample.product, ...product }}
          page={page}
          level="guide"
          rail={rail}
          dark={dark}
          onGo={tap}
          onLevel={tap}
          onProject={tap}
          onHelp={tap}
          onDark={tap}
          onPanel={tap}
          onSend={tap}
          panelOpen={moment !== 'side'}
          agent={{
            name: agent,
            about: moment === 'rail' ? (host.rail[0]?.label ?? '') : t(`studio.frame.page.${page}`),
            where: studioSample.product.machine,
            messages: talk,
          }}
        >
          {page === 'release' ? (
            <ReleasePage release={later.release} onAction={tap} />
          ) : page === 'live' ? (
            <LivePage
              live={later.live.live}
              tab="servers"
              servers={later.servers}
              usage={later.usage}
            />
          ) : (
            <ScenePage data={simple} look="ready" device="phone" />
          )}
        </StudioFrame>
      </StudioPlaces>
    </LevelChoiceContext>
  );
  return moment === 'theme-host' ? <HostLook dark={dark}>{frame}</HostLook> : frame;
}

/** The host's theme over the whole studio: its tokens only; the layout stays the studio's. */
function HostLook({ dark, children }: { dark: boolean; children: ReactNode }) {
  return (
    <>
      <style>{hostCss}</style>
      <div data-host-theme="" data-mode={dark ? 'dark' : 'light'} style={{ height: '100%' }}>
        {children}
      </div>
    </>
  );
}
