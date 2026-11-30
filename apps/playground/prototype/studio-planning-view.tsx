import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { StudioPlaces } from '../../../packages/admin-shell/src/workbench/app/places.ts';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { BriefPage } from '../../../packages/admin-shell/src/workbench/studio/loop/BriefPage.tsx';
import { JourneysPage } from '../../../packages/admin-shell/src/workbench/studio/loop/JourneysPage.tsx';
import { PlanPage } from '../../../packages/admin-shell/src/workbench/studio/loop/PlanPage.tsx';
import type { StepDraft } from '../../../packages/admin-shell/src/workbench/studio/loop/SaveStep.tsx';
import type { StudioPlanningProps } from './studio-planning-data.ts';

const tap = () => {};
export function StudioPlanning(props: StudioPlanningProps) {
  const t = useT();
  const dark = useDarkMode();
  const { page, sample, talk, facts } = props;
  return (
    <StudioPlaces state={facts} page={page}>
      <StudioFrame
        product={sample.product}
        level="guide"
        rail={{ form: 'loop', stage: page }}
        page={page}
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
        <PlanningPage {...props} />
      </StudioFrame>
    </StudioPlaces>
  );
}

function PlanningPage(props: StudioPlanningProps) {
  const t = useT();
  const { sample, page, save, writing, why, open, answer } = props;
  const [change, setChange] = useState(open?.id);
  const draft: StepDraft = {
    save,
    writing,
    onSave: save?.state === 'unsaved' ? tap : undefined,
    why: why
      ? t(`studio.loop.planning.why.${why}`, { agent: sample.product.agent.name })
      : undefined,
  };
  if (page === 'brief')
    return (
      <BriefPage
        sample={sample}
        level="guide"
        draft={draft}
        onNext={tap}
        onAnswer={answer ? tap : undefined}
        onAction={tap}
      />
    );
  if (page === 'plan')
    return (
      <PlanPage
        sample={sample}
        draft={draft}
        onNext={tap}
        onLibrary={tap}
        onAction={tap}
        open={open?.id === change ? open : undefined}
        onOpen={(id) => setChange((old) => (old === id ? undefined : id))}
      />
    );
  return (
    <JourneysPage
      sample={sample}
      draft={draft}
      onStart={tap}
      onAction={tap}
      onNext={props.state === 'journeys-empty' ? undefined : tap}
      onPlay={tap}
      onRole={tap}
    />
  );
}
