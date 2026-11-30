// Made-up data for v0.7.3's scenes: Status with lines from modules and extensions, and an
// operator's alerts. Every name, number and address here is invented.
import type * as admin from '../../admin/src/prototype/views.ts';
import { NOW, status } from './operations.ts';
import { operatorEmail } from './pilot-app.ts';

export { NOW };

/** Taps do nothing in a scene. */
const tap = () => {};
const ago = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

export const product = 'Playground';

/** The built-in lines all healthy, so the scenes show the modules' lines. */
const healthy: admin.StatusViewData = {
  ...status,
  processes: status.processes.map((p) => ({
    ...p,
    status: 'healthy' as const,
    lastSeenAt: ago(0),
  })),
  // Healthy means something was sent and went through: nothing sent would be Unknown.
  traffic: status.traffic.map((s) => ({
    ...s,
    status: 'healthy' as const,
    total: Math.max(s.total, 3),
    failed: 0,
  })),
};

/** The playground's extensions, each reporting what it runs: all healthy. */
const extensions: admin.ModuleGroup[] = [
  {
    key: 'payments',
    name: 'Payments',
    lines: [
      {
        key: 'webhooks',
        name: 'Webhooks',
        status: 'healthy',
        value: '0 waiting',
        lastSeenAt: ago(2),
        onOpen: tap,
      },
      { key: 'provider', name: 'Payment provider', status: 'healthy', lastSeenAt: ago(1) },
    ],
  },
  {
    key: 'waitlist',
    name: 'Waitlist',
    lines: [
      {
        key: 'invites',
        name: 'Invite emails',
        status: 'healthy',
        value: '12 sent today',
        onOpen: tap,
      },
    ],
  },
];

export const statusLines: admin.StatusViewData = { ...healthy, modules: extensions };

/** Webhooks down with work piling up; invites never reported (Unknown, never green). */
export const statusLinesDown: admin.StatusViewData = {
  ...healthy,
  modules: [
    {
      key: 'payments',
      name: 'Payments',
      lines: [
        { key: 'provider', name: 'Payment provider', status: 'healthy', lastSeenAt: ago(1) },
        {
          key: 'webhooks',
          name: 'Webhooks',
          status: 'down',
          value: '38 waiting',
          lastSeenAt: ago(22),
          onOpen: tap,
        },
      ],
    },
    {
      key: 'waitlist',
      name: 'Waitlist',
      lines: [
        { key: 'invites', name: 'Invite emails', status: 'unknown', lastSeenAt: null, onOpen: tap },
      ],
    },
  ],
};

/** A console with many modules, in no order: the view puts the worst first. */
export const statusManyGroups: admin.StatusViewData = {
  ...healthy,
  modules: [
    {
      key: 'workers',
      name: 'Workers',
      lines: [
        {
          key: 'images',
          name: 'Image workers',
          status: 'healthy',
          value: '4 running',
          lastSeenAt: ago(0),
          onOpen: tap,
        },
        {
          key: 'video',
          name: 'Video workers',
          status: 'degraded',
          value: '1 of 3 running',
          lastSeenAt: ago(0),
          onOpen: tap,
        },
      ],
    },
    {
      key: 'queue',
      name: 'Queue',
      lines: [
        {
          key: 'waiting',
          name: 'Jobs waiting',
          status: 'healthy',
          value: '12 waiting',
          onOpen: tap,
        },
        { key: 'oldest', name: 'Oldest job', status: 'healthy', value: '40 s' },
      ],
    },
    {
      key: 'imports',
      name: 'Imports',
      lines: [
        {
          key: 'nightly',
          name: 'Nightly import',
          status: 'down',
          value: '0 of 3 files',
          lastSeenAt: ago(310),
          onOpen: tap,
        },
        { key: 'uploads', name: 'Uploads', status: 'healthy', lastSeenAt: ago(3), onOpen: tap },
      ],
    },
    {
      key: 'search',
      name: 'Search index',
      lines: [
        { key: 'index', name: 'Index', status: 'unknown', lastSeenAt: null, onOpen: tap },
        { key: 'suggestions', name: 'Suggestions', status: 'off' },
      ],
    },
    {
      key: 'reports',
      name: 'Reports',
      lines: [{ key: 'weekly', name: 'Weekly report', status: 'healthy', lastSeenAt: ago(90) }],
    },
  ],
};

/** The Owner whose menu is open. */
export const owner = {
  product,
  name: 'Sam Okafor',
  email: operatorEmail,
  roles: ['owner'],
  mode: 'system',
} as const;
