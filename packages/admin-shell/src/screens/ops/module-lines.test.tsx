// Status's lines from modules and extensions (BR3): grouped by module, worst first, Unknown never
// green, each line's age when the checks ran, a link only where the module gives one. English and en-XA.
import { formatDateTime, formatRelativeTime } from '@buffcore/i18n';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { worstFirst } from './ModuleLines.tsx';
import { StatusView } from './StatusView.tsx';
import type { ModuleGroup, StatusViewData } from './status-types.ts';

const AT = '2026-10-13T14:30:00.000Z';
/** `s` seconds before the checks ran. */
const before = (s: number) => new Date(Date.parse(AT) - s * 1000).toISOString();

const base: StatusViewData = {
  checkedAt: AT,
  processes: [{ key: 'api', name: 'API', status: 'healthy', lastSeenAt: AT }],
  stores: [{ key: 'database', status: 'healthy' }],
  traffic: [],
  backups: [{ kind: 'backup', status: 'healthy', lastRunAt: AT, lastOkAt: AT, reason: null }],
};

const open = vi.fn();
const modules: ModuleGroup[] = [
  {
    key: 'queue',
    name: 'Queue',
    lines: [{ key: 'waiting', name: 'Jobs waiting', status: 'healthy', value: '12 waiting' }],
  },
  {
    key: 'imports',
    name: 'Imports',
    lines: [
      { key: 'uploads', name: 'Uploads', status: 'healthy', lastSeenAt: before(4) },
      {
        key: 'nightly',
        name: 'Nightly',
        status: 'down',
        lastSeenAt: before(22 * 60),
        onOpen: open,
      },
    ],
  },
  {
    key: 'search',
    name: 'Search index',
    lines: [
      { key: 'index', name: 'Index', status: 'unknown', lastSeenAt: null },
      { key: 'suggest', name: 'Suggestions', status: 'off' },
    ],
  },
];

const show = (groups: readonly ModuleGroup[], locale = 'en') =>
  renderIn(<StatusView {...base} modules={groups} onRefresh={() => {}} />, locale);

describe('Status with modules’ lines', () => {
  it('puts the module with the worst line first, and its worst line first', () => {
    const sorted = worstFirst(modules);
    expect(sorted.map((g) => g.key)).toEqual(['imports', 'search', 'queue']);
    expect(sorted[0]?.lines.map((l) => l.key)).toEqual(['nightly', 'uploads']);
    expect(worstFirst([{ key: 'empty', name: 'Empty', lines: [] }])).toEqual([]);
  });

  it('shows each module under its name, in that order', () => {
    show(modules);
    const lists = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(lists.indexOf('Imports')).toBeLessThan(lists.indexOf('Search index'));
    expect(lists.indexOf('Search index')).toBeLessThan(lists.indexOf('Queue'));
  });

  it('says each state in words; Unknown is never green, Off is Off', () => {
    show(modules);
    const unknown = screen.getByText('Unknown');
    expect(unknown.style.border).toContain('dashed');
    expect(unknown.style.background).not.toContain('success');
    expect(screen.getByText('Nothing reported yet')).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.getByText('12 waiting')).toBeTruthy();
  });

  it('shows each line’s age when the checks ran, never the clock time', () => {
    show(modules);
    expect(screen.getByText('Last heard 4 seconds ago')).toBeTruthy();
    expect(screen.getByText('Last heard 22 minutes ago')).toBeTruthy();
    // The API's heartbeat, as the checks ran.
    expect(screen.getByText('Last heard now')).toBeTruthy();
    expect(screen.queryByText(`Last heard ${formatDateTime('en', AT)}`)).toBeNull();
  });

  it('says the age in the reader’s language', () => {
    show(modules, 'es');
    expect(screen.getByText('Última señal: hace 4 segundos')).toBeTruthy();
  });

  it('names a module’s line that is down in the banner', () => {
    show(modules);
    expect(screen.getByText('1 part is down')).toBeTruthy();
    expect(screen.getByText(/Imports: Nightly/)).toBeTruthy();
  });

  it('is all healthy only when every module’s line is', () => {
    show([modules[0] as ModuleGroup]);
    expect(screen.getByText('Everything checked is healthy.')).toBeTruthy();
  });

  it('links a line to its module’s screen only when the module gives one', () => {
    show(modules);
    fireEvent.click(screen.getByRole('button', { name: 'Nightly' }));
    expect(open).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Uploads' })).toBeNull();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const data = ['Search index', 'Suggestions', 'Jobs waiting', '12 waiting', 'Imports', 'Queue'];
    const words = [...data, 'Uploads', 'Nightly', 'Index', 'API'];
    const ages = [
      formatRelativeTime('en-XA', -4, 'second'),
      formatRelativeTime('en-XA', -22, 'minute'),
    ];
    const now = formatRelativeTime('en-XA', 0, 'second');
    const { container } = show(modules, 'en-XA');
    expect(plainEnglish(container, [formatDateTime('en-XA', AT), ...ages, now, ...words])).toEqual(
      [],
    );
  });
});
