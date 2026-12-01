import {
  BRAND_DIRECTIONS,
  OFFERED_DIRECTIONS,
  type StudioState,
} from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import type { BrandSample } from '../studio/loop/BrandPage.tsx';
import type { BriefSample } from '../studio/loop/BriefPage.tsx';
import type { JourneysSample } from '../studio/loop/JourneysPage.tsx';
import type { PlanSample } from '../studio/loop/PlanPage.tsx';
import { agentName } from './agents.ts';
import { brandDirection } from './loop-stage.ts';
import { questionLines } from './questions.ts';

export { loopStage, railStage } from './loop-stage.ts';

const product = (state: StudioState) => ({
  ...state.product,
  agent: { name: agentName(state.agents.file?.default ?? 'claude') },
});
const section = (state: StudioState, ...names: string[]) => {
  const entries = Object.entries(state.plan?.brief?.sections ?? {});
  return entries.find(([key]) => names.includes(key.toLowerCase()))?.[1] ?? '';
};
const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

/** The brief reader removes template prompts, leaving empty section values. */
export function briefHasContent(state: StudioState): boolean {
  return Object.values(state.plan?.brief?.sections ?? {}).some((answer) => Boolean(answer.trim()));
}

/** Empty fields stay empty: neither template prompts nor sample answers become facts. */
export function briefProps(state: StudioState): BriefSample {
  return {
    product: product(state),
    notThis: state.plan?.notThis ?? [],
    brief: {
      what: section(state, 'the idea'),
      who: lines(section(state, 'who it is for')).map((role) => ({ role })),
      kind: state.plan?.brief?.kind?.toUpperCase() as 'B2B' | 'B2C' | undefined,
      earns: section(state, 'how it earns'),
      must: lines(section(state, 'must do')),
      later: lines(section(state, 'later', 'not this time')),
      questions: questionLines(section(state, 'open questions', 'preguntas abiertas')),
    },
  };
}

export function planProps(state: StudioState): PlanSample {
  const changes = state.plan?.changes ?? [];
  const milestones = [...(state.plan?.milestones ?? [])];
  for (const change of changes) {
    if (
      !milestones.some(
        (milestone) => milestone.changes.includes(change.id) || milestone.name === change.milestone,
      )
    )
      milestones.push({ name: change.milestone, changes: [] });
  }
  return {
    product: product(state),
    extensions: [],
    milestones: milestones.map((milestone) => ({
      id: milestone.name,
      name: milestone.name,
      changes: [
        ...new Set([
          ...milestone.changes,
          ...changes
            .filter((change) => change.milestone === milestone.name)
            .map((change) => change.id),
        ]),
      ].map((id) => {
        const change = changes.find((change) => change.id === id);
        return {
          id,
          name: change?.title ?? '',
          touches: change?.touches ?? [],
          after: change?.dependsOn,
          ...(change ? { state: change.state } : {}),
        };
      }),
    })),
  };
}

export function journeysProps(state: StudioState): JourneysSample {
  return {
    product: product(state),
    brief: briefProps(state).brief,
    journeys: (state.plan?.journeys ?? []).map((role) => ({
      role: role.role,
      where: role.where,
      journeys: role.names.map((name) => ({
        ...(role.detailsTruncated && !role.details?.some((detail) => detail.name === name)
          ? { truncated: true }
          : {}),
        ...role.details?.find((detail) => detail.name === name),
        id: name,
        name,
        steps: role.steps?.[name] ?? [],
        data: '',
        file: 'plan/journeys.md',
      })),
    })),
  };
}

/** Starter themes use BuffCore's own direction words, never product copy. */
export function brandProps(state: StudioState, t: T, picked?: string): BrandSample {
  const id = brandDirection(state, picked) ?? '';
  // The offered starters first, then the one the product starts from or has picked, when another.
  const kept: string[] = [...OFFERED_DIRECTIONS, state.plan?.theme ?? '', id];
  const shown = BRAND_DIRECTIONS.filter((key) => kept.includes(key));
  const directions = shown
    .map((key) => themes[key])
    .map((theme) => ({
      id: theme.key,
      name: t(`studio.loop.brand.dir.${theme.key}.name`),
      theme: theme.key,
      line: t(`studio.loop.brand.dir.${theme.key}.line`),
      voice: t(`studio.loop.brand.dir.${theme.key}.voice`),
      // Headings and body named apart when they differ (Warm: a serif over a sans).
      type: [...new Set([theme.font.display[0], theme.font.body[0]])].join(' / '),
      radius: theme.radius['radius-control'],
      colors: [
        { name: 'Brand', value: theme.color.light['brand-solid'] },
        { name: 'Tint', value: theme.color.light['brand-tint'] },
        { name: 'Ground', value: theme.color.light['surface-page'] },
        { name: 'Ink', value: theme.color.light['text-strong'] },
      ],
    }));
  const iconDirection = id ? directions.find((direction) => direction.id === id) : directions[0];
  const brandColor =
    iconDirection?.id === state.plan?.theme ? state.plan?.themeColors?.['brand-solid'] : undefined;
  return {
    product: product(state),
    directions,
    brandPick: { id, why: '' },
    icon: { name: state.product.name, color: brandColor ?? iconDirection?.colors[0]?.value },
    // An empty key asks the app for its preview scene.
    proto: { scenes: { app: '' } },
  };
}
