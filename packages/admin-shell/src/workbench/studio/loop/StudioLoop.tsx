// The loop's scene: the studio frame around one moment's page. A scene names a moment and gives the
// sample; nothing is wired, so every click does nothing.
import { useT } from '@buffcore/i18n/react';
import { useDarkMode } from '../frame/layout.ts';
import { StudioFrame } from '../frame/StudioFrame.tsx';
import type { FrameLayout } from '../types.ts';
import { AgentsPage } from './AgentsPage.tsx';
import { BrandPage } from './BrandPage.tsx';
import { BriefPage } from './BriefPage.tsx';
import { JourneysPage } from './JourneysPage.tsx';
import { MOMENTS } from './moments.ts';
import { PlanPage } from './PlanPage.tsx';
import { PrototypePage } from './PrototypePage.tsx';
import { PROTO_VIEWS } from './protoView.ts';
import { StartPage } from './StartPage.tsx';
import type { BriefShort, LoopMoment, LoopSample } from './types.ts';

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
  onPair: () => {},
  onCommentMode: () => {},
  onBuild: () => {},
  onChange: () => {},
  onDevice: () => {},
  onFocus: () => {},
  onJourney: () => {},
  onPlayer: () => {},
  onData: () => {},
  onMarks: () => {},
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

export interface StudioLoopProps {
  moment: LoopMoment;
  sample: LoopSample;
  /** Where the product's web app runs, for the real app inside the prototype; none draws the place empty. */
  appUrl?: string;
  /** Forces the frame's layout; otherwise it measures the width it has. */
  layout?: FrameLayout;
  /** The Brief's Not this project lines, and a section open to read. */
  brief?: { notThis?: readonly string[]; reading?: BriefShort | 'whole' };
}

function MomentPage({
  moment,
  sample,
  brief,
}: Pick<StudioLoopProps, 'moment' | 'sample' | 'brief'>) {
  const level = MOMENTS[moment].level;
  switch (moment) {
    case 'fresh':
      return <StartPage name={sample.product.name} level={level} />;
    case 'agents':
      return <AgentsPage {...inert} sample={sample} />;
    case 'brief':
    case 'autopilot':
      return (
        <BriefPage
          {...inert}
          sample={sample}
          level={level}
          notThis={brief?.notThis}
          reading={brief?.reading}
          onAnswer={brief ? inert.onAction : undefined}
          onAddNot={inert.onAction}
          onEditNot={inert.onAction}
        />
      );
    case 'plan':
      return <PlanPage {...inert} sample={sample} />;
    case 'brand':
      return <BrandPage {...inert} sample={sample} level={level} />;
    case 'brand-picked':
      return <BrandPage {...inert} sample={sample} level={level} picked={sample.brandPick.id} />;
    case 'journeys':
      return <JourneysPage {...inert} sample={sample} />;
    default:
      return <PrototypePage {...inert} sample={sample} view={PROTO_VIEWS[moment]} />;
  }
}

export function StudioLoop({ moment, sample, layout, appUrl, brief }: StudioLoopProps) {
  const t = useT();
  const dark = useDarkMode();
  const def = MOMENTS[moment];
  const { product } = sample;
  const onChange = def.onChange ? sample.proto.change : undefined;
  const about = onChange
    ? `${t(`studio.frame.page.${def.page}`)} · ${onChange.id}`
    : t(`studio.frame.page.${def.page}`);
  return (
    <StudioFrame
      {...inert}
      product={{
        ...product,
        branch: onChange?.branch ?? product.branch,
        agent: { ...product.agent, busy: def.busy ?? product.agent.busy },
      }}
      level={def.level}
      rail={def.rail}
      page={def.page}
      dark={dark}
      layout={layout}
      cover={def.cover}
      appUrl={appUrl}
      agent={{
        name: product.agent.name,
        about,
        messages: sample.talk[moment],
      }}
    >
      <MomentPage moment={moment} sample={sample} brief={brief} />
    </StudioFrame>
  );
}
