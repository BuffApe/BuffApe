// Where each moment of the loop stands: the page open, the rail's form, how involved the person is.
// The sample gives the words; this gives the state the moment is at.
import type { Level, LoopStage, StudioPage, StudioRail } from '../types.ts';
import type { LoopMoment } from './types.ts';

export interface MomentDef {
  page: StudioPage;
  rail: StudioRail;
  level: Level;
  /** The agent is working while the moment is drawn. */
  busy?: boolean;
  /** A full-screen view covers the frame. */
  cover?: boolean;
  /** The branch the person is on, when it isn't main (a change's own). */
  onChange?: boolean;
}

const loop = (stage: LoopStage): StudioRail => ({ form: 'loop', stage });

/** Weeks after the first release: the rail shows the product's places. */
const places: StudioRail = {
  form: 'places',
  marks: {
    work: { count: 3 },
    issues: { count: 4 },
    plan: { meta: 'v4' },
    release: { meta: '1.0.2' },
  },
};

const guide = (page: StudioPage, stage: LoopStage, more: Partial<MomentDef> = {}): MomentDef => ({
  page,
  rail: loop(stage),
  level: 'guide',
  ...more,
});

export const MOMENTS: Record<LoopMoment, MomentDef> = {
  fresh: guide('brief', 'brief'),
  agents: guide('agents', 'brief'),
  brief: guide('brief', 'brief', { busy: true }),
  autopilot: guide('brief', 'brief', { level: 'auto' }),
  plan: guide('plan', 'plan'),
  brand: guide('brand', 'brand'),
  'brand-picked': guide('brand', 'brand'),
  journeys: guide('journeys', 'journeys'),
  'proto-v1': guide('prototype', 'prototype', { onChange: true }),
  'proto-comment': guide('prototype', 'prototype', { onChange: true }),
  'proto-v2': guide('prototype', 'prototype', { onChange: true }),
  approved: guide('prototype', 'prototype', { onChange: true }),
  'proto-states': guide('prototype', 'prototype', { onChange: true }),
  'proto-lanes': { page: 'prototype', rail: places, level: 'guide' },
  'proto-drift': { page: 'prototype', rail: places, level: 'guide' },
  'fs-tablet': guide('prototype', 'prototype', { onChange: true, cover: true }),
  'fs-overview': guide('prototype', 'prototype', { onChange: true, cover: true }),
  'fs-change': guide('prototype', 'prototype', { onChange: true, cover: true }),
};
