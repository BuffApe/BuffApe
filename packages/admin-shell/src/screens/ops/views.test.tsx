// The Kill switches views: the list in its states, who changed a switch, asking before a change,
// and the console's banner while any switch is off. English, Spanish and en-XA.
import type { SwitchRow } from '@buffcore/contracts/ops';
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Loading } from '../../components/states.tsx';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { KillSwitchesView, type KillSwitchesViewProps } from './KillSwitchesView.tsx';
import { SwitchesOff } from './SwitchesOff.tsx';
import { AiCallsSwitchedOff, KillSwitchesAsking, KillSwitchesConsole } from './scenes.tsx';

const ANA = '01928c6e-0000-7000-8000-00000000000a';
const GONE = '01928c6e-0000-7000-8000-0000000000ff';
const CHANGED = '2026-10-12T14:05:00.000Z';
const noop = () => undefined;

const title: SwitchRow = {
  key: 'notes.title',
  kind: 'purpose',
  description: 'Suggests a short title for a new note.',
  off: true,
  changedAt: CHANGED,
  changedBy: ANA,
};
const ask: SwitchRow = {
  key: 'notes.ask',
  kind: 'purpose',
  description: '',
  off: false,
  changedAt: null,
  changedBy: null,
};
const exporting: SwitchRow = {
  key: 'exports',
  kind: 'module',
  description: 'While it is off, no file is made.',
  off: false,
  changedAt: '2026-09-30T10:05:00.000Z',
  changedBy: GONE,
};
const switches = [title, ask, exporting];
const names = { [ANA]: 'Ana Rivera' };
/** What the scenes show as written, in every language. */
const data = [
  'notes.title',
  'notes.ask',
  'exports',
  title.description,
  exporting.description,
  'Ana Rivera',
  formatDateTime('en-XA', CHANGED),
  formatDateTime('en-XA', '2026-09-30T10:05:00.000Z'),
];

const view = (props: Partial<KillSwitchesViewProps> = {}) => (
  <KillSwitchesView switches={switches} names={names} onOff={noop} onOn={noop} {...props} />
);
const rowOf = (key: string, table = 'Kill switches') =>
  within(screen.getByRole('table', { name: table }))
    .getByText(key)
    .closest('[role=row]') as HTMLElement;

describe('KillSwitchesView', () => {
  it('lists each switch: its key and description, kind, state and last change', () => {
    renderIn(view());
    expect(screen.getByRole('heading', { level: 1, name: 'Kill switches' })).toBeTruthy();
    const off = rowOf('notes.title');
    expect(within(off).getByText(title.description)).toBeTruthy();
    expect(within(off).getByText('AI purpose')).toBeTruthy();
    expect(within(off).getByText('Off')).toBeTruthy();
    expect(within(off).getByText('Ana Rivera')).toBeTruthy();
    expect(within(off).getByText(formatDateTime('en', CHANGED))).toBeTruthy();
    expect(within(rowOf('notes.ask')).getByText('Never changed')).toBeTruthy();
    // An operator with no name here is no longer one: never shown as an ID.
    const module = rowOf('exports');
    expect(within(module).getByText('Module')).toBeTruthy();
    expect(within(module).getByText('On')).toBeTruthy();
    expect(within(module).getByText('No longer an operator')).toBeTruthy();
    expect(within(module).queryByText(GONE)).toBeNull();
  });

  it('offers the change each switch allows, named by its key', () => {
    const onOff = vi.fn();
    const onOn = vi.fn();
    renderIn(view({ onOff, onOn }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch on notes.title' }));
    expect(onOn).toHaveBeenCalledWith(title);
    fireEvent.click(screen.getByRole('button', { name: 'Switch off exports' }));
    expect(onOff).toHaveBeenCalledWith(exporting);
    expect(screen.queryByRole('button', { name: 'Switch off notes.title' })).toBeNull();
  });

  it('says so when there are no switches, and shows loading, a notice and a question', () => {
    const { unmount } = renderIn(view({ switches: [] }));
    expect(screen.getByText(/No switches yet/)).toBeTruthy();
    unmount();
    renderIn(
      view({
        state: <Loading />,
        notice: <p>notice</p>,
        overlay: <div role="dialog" aria-label="asking" />,
      }),
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('notice')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'asking' })).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(view(), 'es');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Interruptores de emergencia' }),
    ).toBeTruthy();
    const off = rowOf('notes.title', 'Interruptores de emergencia');
    expect(within(off).getByText('Apagado')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apagar exports' })).toBeTruthy();
    unmount();
    const { container } = renderIn(view(), 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

describe('SwitchesOff', () => {
  it('shows the screen alone while every switch is on', () => {
    renderIn(
      <SwitchesOff off={[]}>
        <p>screen</p>
      </SwitchesOff>,
    );
    expect(screen.getByText('screen')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names the switches that are off above the screen, with a way to Kill switches', () => {
    const onOpen = vi.fn();
    renderIn(
      <SwitchesOff off={[title, exporting]} onOpen={onOpen}>
        <p>screen</p>
      </SwitchesOff>,
    );
    const banner = screen.getByRole('alert');
    expect(within(banner).getByText('2 kill switches are off')).toBeTruthy();
    expect(within(banner).getByText(/notes\.title and exports are stopped/)).toBeTruthy();
    fireEvent.click(within(banner).getByRole('button', { name: 'Open kill switches' }));
    expect(onOpen).toHaveBeenCalled();
    expect(screen.getByText('screen')).toBeTruthy();
  });

  it('on Kill switches itself, has no way there; in Spanish and en-XA', () => {
    const { unmount } = renderIn(<KillSwitchesConsole {...view().props} />, 'es');
    const banner = screen.getByRole('alert');
    expect(within(banner).getByText('Un interruptor de emergencia está apagado')).toBeTruthy();
    expect(within(banner).queryByRole('button')).toBeNull();
    unmount();
    const { container } = renderIn(<KillSwitchesConsole {...view().props} />, 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

describe('asking before a change', () => {
  const asking = (key: string, locale = 'en') =>
    renderIn(<KillSwitchesAsking {...view().props} ask={key} />, locale);

  it('switching a purpose off says what answers instead, how fast, the undo, and that it is recorded', () => {
    asking('notes.ask');
    const dialog = screen.getByRole('dialog', { name: 'Switch off notes.ask?' });
    expect(within(dialog).getByText(/Calls to notes\.ask stop reaching AI/)).toBeTruthy();
    expect(within(dialog).getByText('Every server follows within about 5 seconds.')).toBeTruthy();
    expect(within(dialog).getByText(/Switch it back on at any time\./)).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Switch off' })).toBeTruthy();
  });

  it('switching a module off says, in its own words, what answers instead', () => {
    asking('exports');
    const dialog = screen.getByRole('dialog', { name: 'Switch off exports?' });
    expect(
      within(dialog).getByText(`exports stops its work. ${exporting.description}`),
    ).toBeTruthy();
  });

  it('switching back on asks too, for a purpose and a module', () => {
    const { unmount } = asking('notes.title');
    const dialog = screen.getByRole('dialog', { name: 'Switch notes.title back on?' });
    expect(within(dialog).getByText('Calls to notes.title reach AI again.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Switch on' })).toBeTruthy();
    unmount();
    renderIn(
      <KillSwitchesAsking
        {...view().props}
        switches={[{ ...exporting, off: true }]}
        ask="exports"
      />,
    );
    expect(screen.getByText('exports starts its work again.')).toBeTruthy();
  });

  it('asks nothing for a key it does not list; reads in Spanish and en-XA', () => {
    const { unmount } = asking('nothing');
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    const es = asking('notes.ask', 'es');
    expect(screen.getByRole('dialog', { name: '¿Apagar notes.ask?' })).toBeTruthy();
    es.unmount();
    const { container } = asking('exports', 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

describe('another screen while a switch is off', () => {
  it('shows AI › Calls under the banner, with a way to Kill switches', () => {
    renderIn(
      <AiCallsSwitchedOff off={[title]} calls={[]} filters={{}} onFilters={noop} onOpen={noop} />,
    );
    expect(screen.getByText('A kill switch is off')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open kill switches' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Calls' })).toBeTruthy();
  });
});
