/**
 * Synthetic kill switches for the Kill switches scenes: the playground's two AI purposes. Made
 * up. One operator who changed a switch has no name any more, so the screen shows their ID.
 */
import type { SwitchRow } from '@buffcore/contracts/ops';
import { ANA, LUIS } from './content.ts';

export { names } from './content.ts';

/** Every switch on. */
export const switches: SwitchRow[] = [
  {
    key: 'notes.title',
    kind: 'purpose',
    description: 'Suggests a short title for a new note.',
    off: false,
    changedAt: '2026-10-02T15:20:00.000Z',
    changedBy: LUIS,
  },
  {
    key: 'notes.ask',
    kind: 'purpose',
    description: '',
    off: false,
    changedAt: '2026-09-30T10:05:00.000Z',
    changedBy: '01928c6e-3000-7000-8000-0000000000ff',
  },
];

/** When notes.title was switched off, and by whom. */
export const SWITCHED_OFF_AT = '2026-10-12T14:05:00.000Z';

/** notes.title switched off by Ana Rivera; the rest as they were. */
export const oneOff: SwitchRow[] = switches.map((s) =>
  s.key === 'notes.title' ? { ...s, off: true, changedAt: SWITCHED_OFF_AT, changedBy: ANA } : s,
);
