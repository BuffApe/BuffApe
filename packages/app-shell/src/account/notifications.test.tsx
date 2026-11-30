import {
  getNotificationSettings,
  getUnreadCount,
  listInAppNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationSettings,
  updateNotificationSettings,
} from '@buffcore/contracts/notifications';
import { themes } from '@buffcore/tokens';
import { Text } from '@buffcore/ui';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { routeApi, showScreen } from '../../test/route-api.tsx';
import type { PushControls, PushState } from '../push/index.ts';
import { configureThemes } from '../themes.ts';
import { NotificationSettingsScreen, NotificationsScreen, useUnreadCount } from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const id = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const wait = { timeout: 5000 };

describe('NotificationsScreen and useUnreadCount', () => {
  const message = (n: number, title: string, read: boolean, link: string | null) => ({
    id: id(n),
    kind: 'note_ready',
    title,
    body: `${title}, in full.`,
    link,
    at: '2026-10-12T15:00:00.000Z',
    readAt: read ? '2026-10-12T15:30:00.000Z' : null,
  });
  const setup = () => {
    const items = [
      message(1, 'Your note is ready', false, '/notes/1'),
      message(2, 'Welcome', false, null),
      message(3, 'Last week', true, null),
    ];
    const markRead = (n: (typeof items)[number]) => {
      n.readAt ??= '2026-10-12T16:00:00.000Z';
    };
    const api = routeApi([
      [listInAppNotifications, () => ({ body: { items, nextCursor: null } })],
      [getUnreadCount, () => ({ body: { count: items.filter((n) => !n.readAt).length } })],
      [
        markNotificationRead,
        ({ params }) => {
          const found = items.find((n) => n.id === params.notificationId);
          if (found) markRead(found);
          return { body: { ok: true } };
        },
      ],
      [
        markAllNotificationsRead,
        () => {
          items.forEach(markRead);
          return { body: { ok: true } };
        },
      ],
    ]);
    const onLink = vi.fn();
    const onSettings = vi.fn();
    function Bell() {
      return <Text>{`Bell: ${useUnreadCount()}`}</Text>;
    }
    showScreen(
      api,
      <>
        <Bell />
        <NotificationsScreen
          onLink={onLink}
          onSettings={onSettings}
          onBack={vi.fn()}
          icons={{ note_ready: 'file-text' }}
        />
      </>,
    );
    return { api, onLink, onSettings };
  };

  it('opening one marks it read and follows its link; the bell counts down', async () => {
    const { api, onLink } = setup();
    await screen.findByText('Bell: 2', {}, wait);
    fireEvent.click(await screen.findByText('Your note is ready'));
    expect(onLink).toHaveBeenCalledWith('/notes/1');
    await screen.findByText('Bell: 1', {}, wait);
    expect(api.called(markNotificationRead)[0]?.params).toEqual({ notificationId: id(1) });
  });

  it('opening a read one marks nothing; one without a link goes nowhere', async () => {
    const { api, onLink } = setup();
    fireEvent.click(await screen.findByText('Last week'));
    fireEvent.click(screen.getByText('Welcome'));
    await screen.findByText('Bell: 1', {}, wait);
    expect(api.called(markNotificationRead).map((c) => c.params.notificationId)).toEqual([id(2)]);
    expect(onLink).not.toHaveBeenCalled();
  });

  it('marks all read, then no longer offers it; settings open', async () => {
    const { api, onSettings } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));
    await screen.findByText('Bell: 0', {}, wait);
    await waitFor(
      () => expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull(),
      wait,
    );
    expect(api.called(markAllNotificationsRead)).toHaveLength(1);
    fireEvent.click(button('Notification settings'));
    expect(onSettings).toHaveBeenCalledOnce();
  });
});

describe('NotificationSettingsScreen', () => {
  const setup = (
    quietHours: NotificationSettings['quietHours'] = null,
    fail = false,
    push?: PushControls,
  ) => {
    let saved: NotificationSettings = {
      kinds: [
        {
          key: 'weekly_report',
          label: 'Weekly report',
          channels: ['email', 'push'],
          off: ['push'],
        },
      ],
      quietHours,
    };
    const api = routeApi([
      [getNotificationSettings, () => ({ body: saved })],
      [
        updateNotificationSettings,
        ({ body }) => {
          if (fail) return { status: 500, body: { code: 'internal' } };
          const b = body as { off: Record<string, ('email' | 'push')[]>; quietHours: never };
          saved = {
            kinds: saved.kinds.map((k) => ({ ...k, off: b.off[k.key] ?? [] })),
            quietHours: b.quietHours,
          };
          return { body: saved };
        },
      ],
    ]);
    showScreen(api, <NotificationSettingsScreen onBack={vi.fn()} {...(push ? { push } : {})} />);
    return api;
  };
  const toggle = (name: string) => fireEvent.click(screen.getByRole('switch', { name }));

  it('saves the channels turned off and quiet hours in this time zone', async () => {
    const api = setup();
    await screen.findByText('Weekly report', {}, wait);
    expect(button('Save').getAttribute('aria-disabled')).toBe('true');
    toggle('Weekly report: Phone notifications');
    toggle('Weekly report: Email');
    toggle('Quiet hours');
    fireEvent.click(button('Save'));
    await screen.findByText('Saved', {}, wait);
    expect(api.called(updateNotificationSettings)[0]?.body).toEqual({
      off: { weekly_report: ['email'] },
      quietHours: {
        from: '21:00',
        to: '07:00',
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    });
    expect(button('Save').getAttribute('aria-disabled')).toBe('true');
  });

  it('turning quiet hours off sends none; a failure says so', async () => {
    const api = setup({ from: '22:00', to: '06:30', timeZone: 'America/New_York' }, true);
    await screen.findByText('Times are in America/New York.', {}, wait);
    toggle('Quiet hours');
    fireEvent.click(button('Save'));
    await screen.findByText(/Something went wrong/, {}, wait);
    expect(api.called(updateNotificationSettings)[0]?.body).toEqual({
      off: { weekly_report: ['push'] },
      quietHours: null,
    });
  });

  describe('push on this device', () => {
    const controls = (state: PushState) => ({
      state,
      turnOn: vi.fn(async (): Promise<PushState> => 'on'),
      signOut: vi.fn(async () => {}),
    });

    it('is not shown without push', async () => {
      setup();
      await screen.findByText('Weekly report', {}, wait);
      expect(screen.queryByText('Notifications on this device')).toBeNull();
    });

    it('offers Turn on while off, which asks through usePush', async () => {
      const push = controls('off');
      setup(null, false, push);
      await screen.findByText('Notifications on this device', {}, wait);
      screen.getByText('Off. Turn them on to get phone notifications here.');
      fireEvent.click(button('Turn on'));
      expect(push.turnOn).toHaveBeenCalledTimes(1);
    });

    it('says when it is on, blocked or not possible here, with nothing to tap', async () => {
      setup(null, false, controls('blocked'));
      await screen.findByText(/^Blocked\. Allow notifications/, {}, wait);
      expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
      cleanup();
      setup(null, false, controls('on'));
      await screen.findByText('On. Phone notifications reach you here.', {}, wait);
      cleanup();
      setup(null, false, controls('unavailable'));
      await screen.findByText("This device can't get phone notifications.", {}, wait);
    });
  });
});
