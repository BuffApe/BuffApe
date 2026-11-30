import type { StudioState } from '@buffcore/contracts/workbench';
import type { BrandApproval } from '../../../packages/admin-shell/src/workbench/studio/loop/BrandApproval.tsx';
import type { ProtoView } from '../../../packages/admin-shell/src/workbench/studio/loop/protoView.ts';
import type { StepSave } from '../../../packages/admin-shell/src/workbench/studio/loop/SaveStep.tsx';
import type { AgentMessage } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import { studioSample } from './studio-sample.ts';

export type DesignState = 'brand-approved' | 'brand-waits' | 'proto-record' | 'proto-toolbar';
export interface StudioDesignProps {
  state: DesignState;
  page: 'brand' | 'prototype';
  sample: typeof studioSample;
  save?: StepSave;
  approval?: BrandApproval;
  view?: ProtoView;
  talk: readonly AgentMessage[];
  facts: StudioState;
  appUrl?: string;
  formattedDates?: readonly string[];
}

const files = ['design/DESIGN.md', 'design/theme.ts', 'design/components/NoteCard.tsx'];
const sample = studioSample;
const playing: ProtoView = { version: 'v1', focus: 'both', data: 'full', step: 3 };
const definitions: Record<
  DesignState,
  Partial<StudioDesignProps> & Pick<StudioDesignProps, 'page'>
> = {
  'brand-waits': { page: 'brand', save: { state: 'unsaved', files, branch: 'main' } },
  'brand-approved': {
    page: 'brand',
    save: { state: 'saved', files, branch: 'main', commit: '5d21c07' },
    approval: {
      name: 'Ana Ruiz',
      at: '2026-11-06T14:20:00Z',
      direction:
        sample.directions.find((direction) => direction.id === sample.brandPick.id)?.name ??
        sample.brandPick.id,
      commit: '5d21c07',
    },
  },
  'proto-record': {
    page: 'prototype',
    sample: { ...sample, proto: { ...sample.proto, versions: [] } },
    view: {
      ...playing,
      version: '',
      live: true,
      record: { preview: true, files: ['prototype/scenes.ts', ...files.slice(1)] },
    },
  },
  'proto-toolbar': { page: 'prototype', view: playing },
};

/** The D2 scene's words and records all travel in props, including the conversation. */
export function designData(state: DesignState): StudioDesignProps {
  const definition = definitions[state];
  const talk = sample.talk[definition.page === 'brand' ? 'brand-picked' : 'proto-v1'];
  return {
    state,
    sample,
    ...definition,
    formattedDates: definition.approval
      ? ['en', 'es'].map((locale) =>
          new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(
            new Date(definition.approval?.at ?? ''),
          ),
        )
      : [],
    talk: talk.filter((message) => message.from !== 'system'),
    facts: {
      product: sample.product,
      agents: { file: null, found: [] },
      runs: {},
      seeds: [],
      stack: { state: 'stopped', app: '', admin: '', api: '' },
    },
  };
}
