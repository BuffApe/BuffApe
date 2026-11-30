import { useT } from '@buffcore/i18n/react';
import { StudioPlaces } from '../../../packages/admin-shell/src/workbench/app/places.ts';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { BrandPage } from '../../../packages/admin-shell/src/workbench/studio/loop/BrandPage.tsx';
import { PrototypePage } from '../../../packages/admin-shell/src/workbench/studio/loop/PrototypePage.tsx';
import type { StudioDesignProps } from './studio-design-data.ts';

const tap = () => {};
export function StudioDesign(props: StudioDesignProps) {
  const t = useT();
  const dark = useDarkMode();
  const { page, sample, talk, facts } = props;
  return (
    <StudioPlaces state={facts} page={page}>
      <StudioFrame
        product={sample.product}
        appUrl={props.appUrl}
        level="guide"
        page={page}
        rail={{ form: 'loop', stage: props.approval ? 'journeys' : page }}
        dark={dark}
        onGo={tap}
        onDark={tap}
        onLevel={tap}
        onPanel={tap}
        onSend={tap}
        agent={{
          name: sample.product.agent.name,
          about: t(`studio.frame.page.${page}`),
          messages: talk,
        }}
      >
        <DesignPage {...props} />
      </StudioFrame>
    </StudioPlaces>
  );
}

function DesignPage({ page, sample, save, approval, view }: StudioDesignProps) {
  if (page === 'brand')
    return (
      <BrandPage
        sample={sample}
        level="guide"
        picked={sample.brandPick.id}
        approval={approval}
        draft={{ save, onSave: tap }}
        onPick={tap}
        onChoose={tap}
        onApprove={tap}
        onJourneys={tap}
      />
    );
  return (
    <PrototypePage
      sample={sample}
      view={view}
      onRecord={tap}
      onApprove={tap}
      onCompare={tap}
      onVersion={tap}
      onCommentMode={tap}
      onJourney={tap}
      onPlayer={tap}
      onData={tap}
      onDevice={tap}
      onFocus={tap}
      onMarks={tap}
      onFullScreen={tap}
      onAction={tap}
    />
  );
}
