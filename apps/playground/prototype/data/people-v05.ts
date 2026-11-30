// Synthetic data for an account's v0.5 tabs (version C): a made-up family account with two
// members (Ana and Luis Rivera) and two profiles (Mia and Theo; a third was deleted), its devices, consents, exports
// and deletions, and its delivery log. Every name, device and address is invented.
import type {
  ConsentRow,
  DeviceRow,
  MessageRow,
  PrivacyRequestRow,
} from '../../admin/src/prototype/views.ts';

export const displayId = 'ACC-4F7Q2';

export const devices: DeviceRow[] = [
  {
    id: 'dev-1',
    name: 'Kitchen tablet',
    profiles: ['Mia', 'Theo'],
    pairedAt: '2026-09-02T17:40:00Z',
    pairedBy: 'Ana Rivera',
    lastSeenAt: '2026-10-12T15:05:00Z',
  },
  {
    id: 'dev-2',
    name: 'Mia’s laptop',
    profiles: ['Mia'],
    pairedAt: '2026-09-20T19:12:00Z',
    pairedBy: 'Luis Rivera',
    lastSeenAt: '2026-10-11T22:30:00Z',
  },
  {
    id: 'dev-3',
    name: 'Ana’s phone',
    profiles: ['Mia', 'Theo'],
    pairedAt: '2026-10-12T08:02:00Z',
    pairedBy: 'Ana Rivera',
    lastSeenAt: null,
  },
];

export const consents: ConsentRow[] = [
  {
    id: 'con-1',
    kind: 'Terms of use',
    profile: null,
    method: 'Signed in and agreed',
    textVersion: 3,
    textLocale: 'en',
    givenBy: 'Ana Rivera',
    givenAt: '2026-09-01T16:20:00Z',
    withdrawnAt: null,
    withdrawnBy: null,
  },
  {
    id: 'con-2',
    kind: 'Parental consent',
    profile: 'Mia',
    method: 'Card check',
    textVersion: 2,
    textLocale: 'en',
    givenBy: 'Ana Rivera',
    givenAt: '2026-09-01T16:24:00Z',
    withdrawnAt: null,
    withdrawnBy: null,
  },
  {
    id: 'con-3',
    kind: 'Parental consent',
    profile: 'Theo',
    method: 'Signed form',
    textVersion: 2,
    textLocale: 'es',
    givenBy: 'Luis Rivera',
    givenAt: '2026-09-03T18:05:00Z',
    withdrawnAt: null,
    withdrawnBy: null,
  },
  {
    id: 'con-4',
    kind: 'Voice practice',
    profile: 'Theo',
    method: 'Signed in and agreed',
    textVersion: 1,
    textLocale: 'es',
    givenBy: 'Luis Rivera',
    givenAt: '2026-09-03T18:07:00Z',
    withdrawnAt: '2026-10-06T20:15:00Z',
    withdrawnBy: 'Luis Rivera',
  },
];

const request = {
  about: 'account',
  profile: null,
  askedBy: 'Ana Rivera',
  until: null,
  reason: null,
} as const;

const expired: PrivacyRequestRow = {
  ...request,
  id: 'req-1',
  type: 'export',
  askedAt: '2026-09-10T14:00:00Z',
  status: 'expired',
  until: '2026-09-17T14:02:00Z',
};

/** An export being made, asked from People by the Owner. */
export const exportRunning: PrivacyRequestRow[] = [
  {
    ...request,
    id: 'req-2',
    type: 'export',
    askedBy: 'Sam Okafor',
    askedAt: '2026-10-12T15:10:00Z',
    status: 'running',
  },
  expired,
];

export const exportReady: PrivacyRequestRow[] = [
  {
    ...request,
    id: 'req-2',
    type: 'export',
    askedBy: 'Sam Okafor',
    askedAt: '2026-10-12T15:10:00Z',
    status: 'ready',
    until: '2026-10-19T15:11:00Z',
  },
  expired,
];

export const exportFailed: PrivacyRequestRow[] = [
  {
    ...request,
    id: 'req-2',
    type: 'export',
    askedAt: '2026-10-12T15:10:00Z',
    status: 'failed',
    until: '2026-10-12T15:12:00Z',
    reason: 'storage: 503 Service Unavailable',
  },
  expired,
];

/** The account's deletion waiting out its hold, asked by a member in the app. */
export const deletionHeld: PrivacyRequestRow[] = [
  {
    ...request,
    id: 'req-3',
    type: 'delete',
    askedAt: '2026-10-12T09:30:00Z',
    status: 'held',
    until: '2026-10-26T09:30:00Z',
  },
  expired,
];

/** A profile deleted, another profile's deletion cancelled during its hold. */
export const profileDeletions: PrivacyRequestRow[] = [
  {
    ...request,
    id: 'req-5',
    type: 'delete',
    about: 'profile',
    profile: 'Theo',
    askedBy: 'Luis Rivera',
    askedAt: '2026-10-09T19:00:00Z',
    status: 'cancelled',
    until: '2026-10-10T08:15:00Z',
  },
  {
    ...request,
    id: 'req-4',
    type: 'delete',
    about: 'profile',
    askedAt: '2026-09-12T10:00:00Z',
    status: 'done',
    until: '2026-09-26T10:00:00Z',
  },
  expired,
];

const message = { reason: null, heldUntil: null, title: null } as const;

export const messages: MessageRow[] = [
  {
    ...message,
    id: 'msg-1',
    label: 'Your data is ready',
    channel: 'email',
    to: 'Ana Rivera',
    locale: 'en',
    at: '2026-10-12T15:11:00Z',
    status: 'delivered',
  },
  {
    ...message,
    id: 'msg-2',
    label: 'Your data is ready',
    channel: 'in-app',
    to: 'Ana Rivera',
    locale: 'en',
    at: '2026-10-12T15:11:00Z',
    status: 'delivered',
    title: 'Your data is ready to download',
  },
  {
    ...message,
    id: 'msg-3',
    label: 'PIN changed',
    channel: 'email',
    to: 'Luis Rivera',
    locale: 'es',
    at: '2026-10-12T08:05:00Z',
    status: 'bounced',
    reason: 'Mailbox full (552)',
  },
  {
    ...message,
    id: 'msg-4',
    label: 'Note reminder',
    channel: 'push',
    to: 'Kitchen tablet',
    locale: 'en',
    at: '2026-10-12T03:40:00Z',
    status: 'held',
    heldUntil: '2026-10-12T11:00:00Z',
  },
  {
    ...message,
    id: 'msg-5',
    label: 'Note reminder',
    channel: 'push',
    to: 'Mia’s laptop',
    locale: 'en',
    at: '2026-10-11T18:00:00Z',
    status: 'failed',
    reason: 'web push: 410 Gone (subscription expired)',
  },
  {
    ...message,
    id: 'msg-6',
    label: 'Note reminder',
    channel: 'email',
    to: 'Luis Rivera',
    locale: 'es',
    at: '2026-10-11T18:00:00Z',
    status: 'queued',
  },
  {
    ...message,
    id: 'msg-7',
    label: 'Note reminder',
    channel: 'push',
    to: 'Ana’s phone',
    locale: 'en',
    at: '2026-10-11T18:00:00Z',
    status: 'no-service',
  },
  {
    ...message,
    id: 'msg-8',
    label: 'Sign-in code',
    channel: 'email',
    to: 'Ana Rivera',
    locale: 'en',
    at: '2026-10-10T07:58:00Z',
    status: 'sent',
  },
];
