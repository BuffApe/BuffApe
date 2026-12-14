// The studio's start page, Where it runs, the app icon and Not this project, each inside the studio
// frame: the real pure views with sample data (nothing wired).
import { useT } from '@buffcore/i18n/react';
import { Page as StudioPageFrame } from '../../../packages/admin-shell/src/components/Page.tsx';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import {
  AppIconCard,
  type AppIconCardProps,
} from '../../../packages/admin-shell/src/workbench/studio/loop/AppIconCard.tsx';
import { BrandPage } from '../../../packages/admin-shell/src/workbench/studio/loop/BrandPage.tsx';
import { BriefPage } from '../../../packages/admin-shell/src/workbench/studio/loop/BriefPage.tsx';
import {
  StartPage,
  type StartPageProps,
} from '../../../packages/admin-shell/src/workbench/studio/loop/StartPage.tsx';
import { SetupPage } from '../../../packages/admin-shell/src/workbench/studio/run/SetupPage.tsx';
import type { WhereItRunsProps } from '../../../packages/admin-shell/src/workbench/studio/run/WhereItRuns.tsx';
import type { StudioPage } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import { studioLater } from './studio-later-sample.ts';
import type { studioSample } from './studio-sample.ts';

const tap = () => {};

export interface StudioStartProps {
  /** The loop's sample, as the scene's data (so its words are not flagged as plain English). */
  sample: typeof studioSample;
  page: 'start' | 'setup' | 'brand' | 'brief' | 'release';
  start?: Partial<StartPageProps>;
  where?: WhereItRunsProps;
  icon?: AppIconCardProps;
  notThis?: { lines: string[]; typing?: string };
}

function Page(props: StudioStartProps) {
  const { sample } = props;
  const t = useT();
  switch (props.page) {
    case 'release':
      return (
        <StudioPageFrame title={t('studio.frame.page.release')}>
          {props.icon && <AppIconCard {...props.icon} />}
        </StudioPageFrame>
      );
    case 'setup':
      return (
        <SetupPage
          setup={studioLater.setup}
          runs={{}}
          where={props.where && { ...props.where, onEnable: tap, onDisable: tap }}
        />
      );
    case 'brand':
      return <BrandPage sample={sample} level="guide" picked={sample.brandPick.id} onPick={tap} />;
    case 'brief':
      return <BriefPage sample={sample} notThis={props.notThis?.lines} />;
    default:
      return (
        <StartPage
          name={props.sample.product.name}
          level="guide"
          onLevel={tap}
          onStart={tap}
          {...props.start}
        />
      );
  }
}

const FRAME: Record<StudioStartProps['page'], { page: StudioPage; loop: boolean }> = {
  start: { page: 'brief', loop: true },
  brief: { page: 'brief', loop: true },
  brand: { page: 'brand', loop: true },
  setup: { page: 'setup', loop: false },
  release: { page: 'release', loop: false },
};

/** One page of the start slice inside the studio frame. */
export function StudioStart(props: StudioStartProps) {
  const t = useT();
  const dark = useDarkMode();
  const at = FRAME[props.page];
  return (
    <StudioFrame
      product={props.sample.product}
      level="guide"
      rail={
        at.loop
          ? { form: 'loop', stage: at.page === 'brand' ? 'brand' : 'brief' }
          : { form: 'places' }
      }
      page={at.page}
      dark={dark}
      onGo={tap}
      onDark={tap}
      onLevel={tap}
      onPanel={tap}
      onSend={tap}
      agent={{
        name: props.sample.product.agent.name,
        about: t(`studio.frame.page.${at.page}`),
        messages: [],
      }}
    >
      <Page {...props} />
    </StudioFrame>
  );
}
