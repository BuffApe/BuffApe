// Operations › Status and the `apps` switch (v0.6, version P2): honest states (never heard from is
// Unknown, never green), what to look at first, backups proven by a restore test, and maintenance
// asked first with an optional "back by". English and en-XA.
import type { SwitchRow } from '@buffcore/contracts/ops';
import { formatDateTime, formatRelativeTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { AppsSwitchDialog, backByAt } from './AppsSwitchDialog.tsx';
import { KillSwitchesView } from './KillSwitchesView.tsx';
import { StatusView } from './StatusView.tsx';
import { SwitchesOff } from './SwitchesOff.tsx';
import type { StatusViewData } from './status-types.ts';

const AT = '2026-10-13T14:30:00.000Z';

const data: StatusViewData = {
  checkedAt: AT,
  processes: [
    { key: 'api', name: 'API', status: 'healthy', lastSeenAt: AT },
    { key: 'worker', name: 'Worker', status: 'down', lastSeenAt: AT },
    { key: 'speech', name: 'Speech', status: 'unknown', lastSeenAt: null },
  ],
  stores: [
    { key: 'database', status: 'healthy' },
    { key: 'redis', status: 'down' },
  ],
  traffic: [
    { key: 'anthropic', name: 'Anthropic', kind: 'ai', status: 'degraded', total: 10, failed: 2 },
    { key: 'push', name: 'FCM', kind: 'push', status: 'unknown', total: 0, failed: 0 },
  ],
  backups: [
    { kind: 'backup', status: 'healthy', lastRunAt: AT, lastOkAt: AT, reason: null },
    {
      kind: 'restore_test',
      status: 'down',
      lastRunAt: AT,
      lastOkAt: null,
      reason: 'counts_differ',
    },
  ],
};

const never = [
  { kind: 'backup', status: 'unknown', lastRunAt: null, lastOkAt: null, reason: null },
  { kind: 'restore_test', status: 'unknown', lastRunAt: null, lastOkAt: null, reason: null },
] as const;

const healthy: StatusViewData = {
  ...data,
  processes: [data.processes[0] as StatusViewData['processes'][number]],
  stores: [{ key: 'database', status: 'healthy' }],
  traffic: [],
  backups: [data.backups[0] as StatusViewData['backups'][number]],
};

describe('Status', () => {
  it('shows each state in words; Unknown is never green', () => {
    renderIn(<StatusView {...data} onRefresh={() => {}} />);
    expect(screen.getAllByText('Unknown')).toHaveLength(2);
    expect(screen.getByText('Never heard from since the stack started')).toBeTruthy();
    expect(screen.getByText('No notifications sent, so its state isn’t known')).toBeTruthy();
    expect(screen.getByText('2 of 10 calls failed')).toBeTruthy();
    for (const badge of screen.getAllByText('Unknown')) {
      expect(badge.style.border).toContain('dashed');
      expect(badge.style.background).not.toContain('success');
    }
  });

  it('says what is down first, naming it', () => {
    renderIn(<StatusView {...data} onRefresh={() => {}} />);
    expect(screen.getByText('3 parts are down')).toBeTruthy();
    expect(
      screen.getByText('Worker, Redis, and Last restore test: look at these first.'),
    ).toBeTruthy();
  });

  it('says when nothing is down but something is not known to be healthy', () => {
    renderIn(
      <StatusView
        {...data}
        processes={data.processes.filter((p) => p.status !== 'down')}
        stores={[{ key: 'database', status: 'healthy' }]}
        backups={[]}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByText('3 parts are degraded or unknown')).toBeTruthy();
  });

  it('says everything is healthy only when it is', () => {
    renderIn(<StatusView {...healthy} onRefresh={() => {}} />);
    expect(screen.getByText('Everything checked is healthy.')).toBeTruthy();
  });

  it('never calls a part healthy while no backup was made or tested', () => {
    renderIn(<StatusView {...healthy} backups={never} onRefresh={() => {}} />);
    expect(screen.queryByText('Everything checked is healthy.')).toBeNull();
    expect(screen.getByText('2 parts are degraded or unknown')).toBeTruthy();
    expect(screen.getByText('No backup yet')).toBeTruthy();
    expect(screen.getByText('Never tested')).toBeTruthy();
  });

  it('says a late backup is late, never healthy', () => {
    const late = { ...healthy.backups[0], status: 'degraded' } as StatusViewData['backups'][number];
    renderIn(<StatusView {...healthy} backups={[late]} onRefresh={() => {}} />);
    expect(screen.getByText('Late')).toBeTruthy();
    expect(screen.getByText('It is more than 2 days old.')).toBeTruthy();
    expect(screen.getByText('1 part is degraded or unknown')).toBeTruthy();
  });

  it('says why a test failed, in words, and that none passed; and checks again', () => {
    const onRefresh = vi.fn();
    renderIn(<StatusView {...data} onRefresh={onRefresh} />);
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(screen.getByText('The restored rows or files don’t match the backup’s.')).toBeTruthy();
    expect(screen.getByText('No restore test has passed yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onRefresh).toHaveBeenCalled();
  });

  it('shows the state instead of the checks while loading', () => {
    renderIn(<StatusView {...data} onRefresh={() => {}} state={<p>Loading…</p>} />);
    expect(screen.queryByText('Processes')).toBeNull();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(<StatusView {...data} onRefresh={() => {}} />, 'en-XA');
    // Intl writes the list's "and", the milliseconds and the ages ("now").
    const data2 = [
      formatDateTime('en-XA', AT),
      formatRelativeTime('en-XA', 0, 'second'),
      'API',
      'Worker',
      'Speech',
      'Anthropic',
      'FCM',
      'and',
    ];
    expect(plainEnglish(container, data2)).toEqual([]);
  });
});

describe('The apps switch', () => {
  it('names the time a choice gives, or none', () => {
    expect(backByAt('60', AT)).toBe('2026-10-13T15:30:00.000Z');
    expect(backByAt('', AT)).toBeNull();
  });

  it('asks first, says the console keeps working, and offers a "back by"', () => {
    const onBackBy = vi.fn();
    const onOk = vi.fn();
    renderIn(
      <AppsSwitchDialog backBy="60" onBackBy={onBackBy} now={AT} onOk={onOk} onCancel={() => {}} />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Switch off the apps?' });
    expect(within(dialog).getByText(/This console keeps working/)).toBeTruthy();
    expect(
      within(dialog).getByText(
        `The notice says the apps are back by ${formatDateTime('en', '2026-10-13T15:30:00.000Z')}.`,
      ),
    ).toBeTruthy();
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: '' } });
    expect(onBackBy).toHaveBeenCalledWith('');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch off the apps' }));
    expect(onOk).toHaveBeenCalled();
  });

  it('says no time when none is picked, in en-XA too', () => {
    const { container } = renderIn(
      <AppsSwitchDialog
        backBy=""
        onBackBy={() => {}}
        now={AT}
        onOk={() => {}}
        onCancel={() => {}}
      />,
      'en-XA',
    );
    expect(plainEnglish(container)).toEqual([]);
  });

  it('says what a channel shows: off with no service, a failed test with nothing sent', () => {
    renderIn(
      <StatusView
        {...healthy}
        traffic={[
          { key: 'email', name: 'Email', kind: 'email', status: 'off', total: 0, failed: 0 },
          {
            key: 'push',
            name: 'FCM',
            kind: 'push',
            status: 'down',
            total: 0,
            failed: 0,
            lastTest: { at: '2026-10-13T12:30:00.000Z', ok: false },
          },
        ]}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByText('No service is on')).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.getByText('Nothing sent, and the last test failed (2 hours ago)')).toBeTruthy();
    expect(screen.getByText('1 part is down')).toBeTruthy();
  });

  it('says in the banner that the apps show the notice while the console works', () => {
    renderIn(
      <SwitchesOff off={[{ key: 'apps' }]}>
        <p>Screen</p>
      </SwitchesOff>,
    );
    expect(
      screen.getByText(/The apps show the maintenance notice; this console keeps working/),
    ).toBeTruthy();
  });

  it('shows the notice’s time on the apps switch while it is off', () => {
    const apps: SwitchRow = {
      key: 'apps',
      kind: 'module',
      description: 'Maintenance.',
      off: true,
      changedAt: AT,
      changedBy: 'u1',
      backBy: '2026-10-13T15:30:00.000Z',
    };
    renderIn(
      <KillSwitchesView
        switches={[apps]}
        names={{ u1: 'Ana Rivera' }}
        onOff={() => {}}
        onOn={() => {}}
      />,
    );
    expect(
      screen.getByText(
        `The notice says back by ${formatDateTime('en', '2026-10-13T15:30:00.000Z')}.`,
      ),
    ).toBeTruthy();
  });
});
