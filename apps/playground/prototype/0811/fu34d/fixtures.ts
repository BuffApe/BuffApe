import type { T } from '@buffcore/i18n';
import type { State } from './store.ts';

export interface Section {
  key: string;
  lines: string[];
  ordered?: boolean;
}
export interface Detail {
  file: string;
  sections: Section[];
}
export function details(state: State, t: T): { change: Detail; journey: Detail } {
  const text = (key: string) => t(`fu34.${key}`);
  const section = (key: string, copies: string[], ordered = false): Section => ({
    key,
    lines: copies.map(text),
    ordered,
  });
  const change = [
    section('goal', ['goalCopy']),
    section('scope', state === 'long' ? ['scopeCopy', 'longCopy'] : ['scopeCopy']),
    section('screens', ['screensCopy']),
    section('data', ['dataCopy']),
    section('steps', ['changeStep1', 'changeStep2'], true),
    section('checks', ['check1', 'check2']),
  ];
  const journey = [
    section('base', ['baseCopy']),
    section('steps', ['journeyStep1', 'journeyStep2', 'journeyStep3'], true),
    section('alternate', ['alternateCopy']),
    section('failure', state === 'long' ? ['failureCopy', 'longCopy'] : ['failureCopy']),
    section('end', ['endCopy']),
  ];
  if (state === 'partial') {
    // Deliberately absent and empty optional sections. No fallback sample is inserted.
    change.splice(2, 1);
    const data = change.find((item) => item.key === 'data');
    if (data) data.lines = [];
    journey.splice(2, 1);
    const end = journey.find((item) => item.key === 'end');
    if (end) end.lines = [];
  }
  const path = state === 'long' ? 'collection-instructions-for-a-large-order/'.repeat(6) : '';
  return {
    change: { file: `plan/changes/${path}C-001-late-cancellation.md`, sections: change },
    journey: { file: `plan/${path}journeys.md`, sections: journey },
  };
}
export const sectionKeys = {
  change: ['goal', 'scope', 'screens', 'data', 'steps', 'checks'],
  journey: ['base', 'steps', 'alternate', 'failure', 'end'],
};
