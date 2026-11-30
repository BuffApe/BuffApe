// The Overview (v0.6, version P1): high flags pinned, what waits in each view (AI drafts only with
// `automation`), AI spend only with `ai`, honest status (Unknown never green), and the week with or
// without its summary. English and en-XA.
import type { Badge, BadgeProps } from '@buffcore/admin-shell';
import type { OverviewViewProps as PublishedOverviewProps } from '@buffcore/admin-shell/prototype';
import type { DevProcess, DevSample } from '@buffcore/admin-shell/workbench';
import { formatDate, formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ICON_PATHS } from '../../components/icons.ts';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import type { FlagRow } from '../inbox/queue-types.ts';
import { OverviewView, type OverviewViewProps } from './OverviewView.tsx';

const AT = '2026-10-12T09:42:00.000Z';
const high: FlagRow = {
  id: 'f1',
  displayId: 'FLG-0041',
  type: 'Test phrase',
  severity: 'high',
  subject: 'A note matched the test phrase',
  about: { account: 'Ana Rivera', profile: 'Mia' },
  assignee: null,
  raisedAt: AT,
  decision: null,
  decidedBy: null,
  decidedAt: null,
};

const props: OverviewViewProps = {
  pinned: [high],
  needs: { safety: 3, high: 1, support: 2, drafts: 1, alerts: 0, reviews: 0 },
  spend: { todayMicro: 410_000, capMicro: 500_000, monthMicro: 9_640_000 },
  status: [
    { key: 'api', name: 'API', status: 'healthy' },
    { key: 'email', name: 'Email', status: 'unknown' },
  ],
  week: {
    from: '2026-10-05',
    to: '2026-10-11',
    activeUsers: 42,
    sessions: null,
    reports: 3,
    flags: 5,
    aiCostMicro: 2_870_000,
    newErrors: 1,
    summary: { writtenAt: AT, paragraphs: ['A steady week.'] },
  },
  onOpen: () => undefined,
  onOpenFlag: () => undefined,
};

describe('Overview', () => {
  it('keeps the 0.8.34 service and stack status types readable by products', () => {
    type Health = 'healthy' | 'degraded' | 'down' | 'unknown';
    type StackState = 'stopped' | 'starting' | 'running' | 'stopping';
    expectTypeOf<BadgeProps['status']>().toEqualTypeOf<Health | undefined>();
    expectTypeOf<ComponentProps<typeof Badge>['status']>().toEqualTypeOf<Health | undefined>();
    expectTypeOf<PublishedOverviewProps['status'][number]['status']>().toEqualTypeOf<Health>();
    expectTypeOf<
      ComponentProps<typeof OverviewView>['status'][number]['status']
    >().toEqualTypeOf<Health>();
    expectTypeOf<DevProcess['state']>().toEqualTypeOf<StackState | undefined>();
    expectTypeOf<DevSample['state']>().toEqualTypeOf<StackState | undefined>();
  });
  it('pins high flags and opens one', () => {
    const onOpenFlag = vi.fn();
    renderIn(<OverviewView {...props} onOpenFlag={onOpenFlag} />);
    expect(screen.getByText('1 high-severity flag waits for you')).toBeTruthy();
    fireEvent.click(screen.getByText('A note matched the test phrase'));
    expect(onOpenFlag).toHaveBeenCalledWith(high);
  });

  it('shows no pinned flags when none is high', () => {
    renderIn(<OverviewView {...props} pinned={[]} />);
    expect(screen.queryByText(/high-severity flag/)).toBeNull();
  });

  it('says what waits where, and opens that view', () => {
    const onOpen = vi.fn();
    renderIn(<OverviewView {...props} onOpen={onOpen} />);
    expect(screen.getByText('1 high')).toBeTruthy();
    expect(screen.getAllByText('Nothing')).toHaveLength(2);
    fireEvent.click(screen.getByText('Support'));
    expect(onOpen).toHaveBeenCalledWith('support');
    fireEvent.click(screen.getByRole('button', { name: 'All status' }));
    expect(onOpen).toHaveBeenCalledWith('status');
  });

  it('leaves out AI drafts without automation, and AI spend without ai', () => {
    renderIn(
      <OverviewView
        {...props}
        needs={{ ...props.needs, drafts: null }}
        spend={null}
        week={props.week && { ...props.week, aiCostMicro: null }}
      />,
    );
    expect(screen.queryByText('AI drafts')).toBeNull();
    expect(screen.queryByText('AI spend')).toBeNull();
    expect(screen.queryByText('AI cost')).toBeNull();
  });

  it('shows today’s spend against the caps', () => {
    renderIn(<OverviewView {...props} />);
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('410000');
    expect(screen.getByText('$0.41')).toBeTruthy();
  });

  it('shows Unknown as Unknown, never as healthy', () => {
    renderIn(<OverviewView {...props} />);
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(screen.getAllByText('Healthy')).toHaveLength(1);
  });

  it.each([
    ['en', 'Off', 'Healthy'],
    ['es', 'Apagado', 'Funciona bien'],
  ])('shows a disabled service as neutral in %s', (locale, label, healthy) => {
    renderIn(
      <OverviewView {...props} status={[]} disabledServices={[{ key: 'email', name: 'Email' }]} />,
      locale,
    );
    const badge = screen.getByText(label);
    expect(badge.querySelector('svg')?.innerHTML).toBe(
      ICON_PATHS.power.replaceAll('/>', '></path>'),
    );
    expect(badge.style.background).toBe('var(--surface-sunken)');
    expect(badge.style.color).toBe('var(--text-body)');
    expect(screen.queryByText(healthy)).toBeNull();
  });

  it('shows the week’s summary, the numbers alone, or that no week has ended', () => {
    const { unmount } = renderIn(<OverviewView {...props} />);
    expect(screen.getByText('A steady week.')).toBeTruthy();
    expect(screen.queryByText('Sessions')).toBeNull();
    unmount();
    const week = props.week && { ...props.week, summary: null };
    const again = renderIn(<OverviewView {...props} week={week} />);
    expect(screen.getByText(/The numbers alone this week/)).toBeTruthy();
    again.unmount();
    renderIn(<OverviewView {...props} week={null} />);
    expect(screen.getByText(/No week has ended yet/)).toBeTruthy();
  });

  it('takes every word from the catalogs in en-XA', () => {
    const { container } = renderIn(<OverviewView {...props} />, 'en-XA');
    const data = [
      formatDateTime('en-XA', AT),
      ...['05', '11'].map((d) =>
        formatDate('en-XA', `2026-10-${d}T00:00:00Z`, { dateStyle: 'medium', timeZone: 'UTC' }),
      ),
      'FLG-0041',
      'A note matched the test phrase',
      'API',
      'Email',
      'A steady week.',
    ];
    expect(plainEnglish(container, data)).toEqual([]);
  });
});
