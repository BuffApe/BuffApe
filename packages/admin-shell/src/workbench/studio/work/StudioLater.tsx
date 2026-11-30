// The later moments' scene: the studio frame around one page of building, running or extensions. A
// scene names a moment and gives the sample; nothing is wired, so every click does nothing.
import { useT } from '@buffcore/i18n/react';
import { AddSheet } from '../extensions/AddSheet.tsx';
import { ExtensionPage } from '../extensions/ExtensionPage.tsx';
import { ExtensionsPage } from '../extensions/ExtensionsPage.tsx';
import { UpgradePage } from '../extensions/UpgradePage.tsx';
import { XBuildPage } from '../extensions/XBuildPage.tsx';
import { useDarkMode } from '../frame/layout.ts';
import { useMachine } from '../frame/machine.ts';
import { StudioFrame } from '../frame/StudioFrame.tsx';
import { AgentsPage } from '../loop/AgentsPage.tsx';
import { AgentAlerts } from '../run/AgentStatesPage.tsx';
import { DevicesPage } from '../run/DevicesPage.tsx';
import { DevServerPage } from '../run/DevServerPage.tsx';
import { HostSheet } from '../run/HostSheet.tsx';
import { IssuesPage } from '../run/IssuesPage.tsx';
import { LivePage } from '../run/LivePage.tsx';
import { ReleasePage } from '../run/ReleasePage.tsx';
import { ReleasesPage } from '../run/ReleasesPage.tsx';
import { SetupPage } from '../run/SetupPage.tsx';
import type { FrameLayout } from '../types.ts';
import { WorkPage } from './DrawnWorkPage.tsx';
import type { LaterMoment, LaterSample, WorkMoment } from './later.ts';
import { LATER } from './moments.ts';
import { RevisionPage } from './RevisionPage.tsx';

const inert = {
  onAction: () => {},
  onNext: () => {},
  onLibrary: () => {},
  onChoose: () => {},
  onPick: () => {},
  onApprove: () => {},
  onRole: () => {},
  onPlay: () => {},
  onVersion: () => {},
  onCompare: () => {},
  onComment: () => {},
  onContext: () => {},
  onCommentMode: () => {},
  onRecord: () => {},
  onBuild: () => {},
  onChange: () => {},
  onDevice: () => {},
  onFocus: () => {},
  onJourney: () => {},
  onPlayer: () => {},
  onData: () => {},
  onMarks: () => {},
  onFullScreen: () => {},
  onTab: () => {},
  onSet: () => {},
  onRun: () => {},
  onStack: () => {},
  onPrototype: () => {},
  onReleases: () => {},
  onRelease: () => {},
  onServer: () => {},
  onPlan: () => {},
  onMerge: () => {},
  onLevel: () => {},
  onProject: () => {},
  onHelp: () => {},
  onDark: () => {},
  onPanel: () => {},
  onGo: () => {},
  onSend: () => {},
};

export interface StudioLaterProps {
  moment: LaterMoment;
  sample: LaterSample;
  /** Where the product's web app runs, for the real app inside a page; none draws the place empty. */
  appUrl?: string;
  /** Forces the frame's layout; otherwise it measures the width it has. */
  layout?: FrameLayout;
}

type Page = Pick<StudioLaterProps, 'moment' | 'sample'>;

const WORK: readonly LaterMoment[] = [
  'building',
  'work',
  'batch',
  'catchup',
  'unplanned',
  'hotfix',
];
const EXTENSIONS: readonly LaterMoment[] = [
  'extensions',
  'library',
  'upgrade',
  'extpage',
  'extadd',
  'xbuild',
];

/** Work in its weeks, and the plan's revision. */
function PlanPage({ moment, sample }: Page) {
  const where = useMachine(sample.product).short;
  if (moment === 'revision') {
    const { view, revision, history, v } = sample.plan;
    return <RevisionPage view={view} revision={revision} history={history} v={v} />;
  }
  return <WorkPage {...inert} view={sample.work[moment as WorkMoment]} where={where} />;
}

/** Everything about the product running, and this computer. */
function RunPage({ moment, sample }: Page) {
  const machine = sample.product.machine;
  const tab = LATER[moment].tab ?? 'app';
  switch (moment) {
    case 'agent-states':
      return (
        <AgentsPage
          {...inert}
          sample={sample.loop}
          top={<AgentAlerts alerts={sample.alerts} machine={machine} />}
        />
      );
    case 'devserver':
      return <DevServerPage {...inert} dev={sample.dev} machine={machine} />;
    case 'devices':
      return <DevicesPage {...inert} devices={sample.devices} machine={machine} />;
    case 'release':
    case 'host':
      return (
        <>
          <ReleasePage {...inert} release={sample.release} />
          {moment === 'host' && <HostSheet version={sample.release.version} />}
        </>
      );
    case 'issues':
      return <IssuesPage issues={sample.issues} />;
    case 'setup':
      return <SetupPage {...inert} setup={sample.setup} />;
    case 'releases':
      return <ReleasesPage {...inert} releases={sample.releases} />;
    default:
      return (
        <LivePage
          live={moment === 'live' ? sample.live.live : sample.live.watch}
          tab={tab}
          servers={sample.servers}
          usage={sample.usage}
        />
      );
  }
}

function ExtensionMoment({ moment, sample }: Page) {
  const ext = sample.ext.items.find((e) => e.id === sample.extOpen) ?? sample.ext.items[0];
  switch (moment) {
    case 'upgrade':
      return <UpgradePage up={sample.upgrade} items={sample.ext.items} />;
    case 'xbuild':
      return <XBuildPage author={sample.author} />;
    case 'extpage':
    case 'extadd':
      return !ext ? null : (
        <>
          <ExtensionPage ext={ext} scene={sample.extScenes[ext.id]} />
          {moment === 'extadd' && <AddSheet ext={ext} add={sample.add} />}
        </>
      );
    default:
      return <ExtensionsPage ext={sample.ext} tab={LATER[moment].extTab ?? 'in'} />;
  }
}

function MomentPage({ moment, sample }: Page) {
  if (WORK.includes(moment) || moment === 'revision') {
    return <PlanPage {...inert} moment={moment} sample={sample} />;
  }
  if (EXTENSIONS.includes(moment)) return <ExtensionMoment moment={moment} sample={sample} />;
  return <RunPage moment={moment} sample={sample} />;
}

export function StudioLater({ moment, sample, layout, appUrl }: StudioLaterProps) {
  const t = useT();
  const dark = useDarkMode();
  const def = LATER[moment];
  const { product } = sample;
  return (
    <StudioFrame
      {...inert}
      product={{
        ...product,
        name: def.author ? sample.author.name : product.name,
        agent: { ...product.agent, busy: def.busy ?? product.agent.busy },
      }}
      level={def.level}
      rail={def.rail}
      page={def.page}
      dark={dark}
      layout={layout}
      appUrl={appUrl}
      agent={{
        name: product.agent.name,
        about: t(`studio.frame.page.${def.page}`),
        messages: sample.talk[moment],
      }}
    >
      <MomentPage moment={moment} sample={sample} />
    </StudioFrame>
  );
}
