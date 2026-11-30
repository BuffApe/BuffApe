import { createI18n } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import type {
  WorkNext,
  WorkPlan,
  WorkUi,
} from '../../../packages/admin-shell/src/workbench/studio/work/types.ts';
import {
  initialWorkUi,
  WorkPage,
} from '../../../packages/admin-shell/src/workbench/studio/work/WorkPage.tsx';
import { simpleData } from './studio-simple-data.ts';
import { SimpleFrame } from './studio-simple-frame.tsx';
import { PanelFrame } from './studio-simple-panel.tsx';
import { type WorkPlan as ScenePlan, sampleCatalog, type WorkLook } from './studio-work-data.ts';

const labels = createI18n({
  catalogs: [
    {
      en: { ...sampleCatalog.en, 'sample.machine': 'this computer' },
      es: { ...sampleCatalog.es, 'sample.machine': 'este equipo' },
    },
  ],
  pseudo: true,
});
const activity = {
  approve: 'approve',
  confirm: 'confirm',
  tests: 'running',
  matching: 'matching',
} satisfies Record<string, WorkNext>;

function localPlan(plan: ScenePlan, locale: string): WorkPlan {
  const title = ({ title }: { title: string }) => labels.t(locale, title);
  const milestones = new Map(plan.milestones.map((item) => [item.id, title(item)]));
  const journeys = new Map(plan.journeys.map((item) => [item.id, title(item)]));
  return {
    currentMilestone: milestones.get(plan.currentMilestone),
    milestones: [...milestones.values()],
    journeys: [...journeys.values()],
    changes: plan.changes.map((change) => {
      const { id, state, dependsOn } = change;
      const milestone = milestones.get(change.milestone) ?? '';
      const col = state === 'done' ? 'done' : state === 'building' ? 'building' : 'planned';
      const next = change.activity
        ? activity[change.activity]
        : state === 'ready'
          ? 'ready'
          : state === 'done'
            ? 'merged'
            : undefined;
      return {
        card: { id, name: title(change), lane: milestone, col },
        milestone,
        journey: journeys.get(change.journey) ?? '',
        state,
        blockers: dependsOn,
        next,
      };
    }),
  };
}

const tap = () => {};

export function StudioWork({ plan, look }: { plan: ScenePlan; look: WorkLook }) {
  const { locale } = useLocale();
  const t = useT();
  const dark = useDarkMode();
  const work = localPlan(plan, locale);
  const [ui, onUi] = useState<WorkUi>(() => ({
    ...initialWorkUi,
    mode:
      look === 'milestone' || look === 'group-expanded'
        ? ('milestone' as const)
        : look === 'journey'
          ? ('journey' as const)
          : ('list' as const),
    full:
      look === 'group-expanded'
        ? { [`milestone:${work.currentMilestone}`]: true }
        : initialWorkUi.full,
    open: look === 'done-expanded' ? { done: true } : initialWorkUi.open,
  }));
  const frame = {
    ...simpleData,
    product: { ...simpleData.product, machine: labels.t(locale, 'sample.machine') },
  };
  return (
    <SimpleFrame
      stage="build"
      pane="page"
      name={simpleData.product.name}
      level={t('studio.frame.level.guide')}
      dark={dark}
      gearOpen={false}
      page={<WorkPage plan={work} ui={ui} onUi={onUi} onSelect={tap} />}
      panel={
        <PanelFrame data={frame} page="work">
          {null}
        </PanelFrame>
      }
    />
  );
}
