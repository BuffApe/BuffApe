// Made-up data for the passkey and user door scenes (W16, a prototype until approved): an
// operator's passkeys and the Owner's list, and a member's AI clients and API keys. Every name,
// date and key here is invented.
import type * as admin from '../../admin/src/prototype/views.ts';
import type * as app from '../../app/src/prototype/views.ts';

export const product = 'Playground';

/** A QR code for a made-up sample secret (`otpauth://totp/Playground:sample`), nothing real. */
export const sampleQr =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0MSA0MSIgc2hhcGUtcmVuZGVyaW5nPSJjcmlzcEVkZ2VzIj48cGF0aCBmaWxsPSIjZmZmZmZmIiBkPSJNMCAwaDQxdjQxSDB6Ii8+PHBhdGggc3Ryb2tlPSIjMDAwMDAwIiBkPSJNMiAyLjVoN20yIDBoMm0xIDBoNW0xIDBoMW00IDBoMm0yIDBoMm0xIDBoN00yIDMuNWgxbTUgMGgxbTMgMGg0bTEgMGgxbTMgMGgxbTEgMGgxbTIgMGgxbTUgMGgxbTUgMGgxTTIgNC41aDFtMSAwaDNtMSAwaDFtMTAgMGgxbTEgMGgybTEgMGgxbTEgMGgxbTMgMGgxbTEgMGgxbTEgMGgzbTEgMGgxTTIgNS41aDFtMSAwaDNtMSAwaDFtMiAwaDJtMSAwaDJtMiAwaDFtMSAwaDFtMSAwaDFtMiAwaDFtMiAwaDFtMSAwaDFtMSAwaDFtMSAwaDNtMSAwaDFNMiA2LjVoMW0xIDBoM20xIDBoMW0yIDBoM20yIDBoMW0zIDBoMW0yIDBoM20yIDBoMW0xIDBoMW0xIDBoMW0xIDBoM20xIDBoMU0yIDcuNWgxbTUgMGgxbTEgMGgxbTIgMGgxbTIgMGgzbTIgMGgxbTEgMGgxbTQgMGgzbTEgMGgxbTUgMGgxTTIgOC41aDdtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDdNMTIgOS41aDFtMiAwaDNtMSAwaDVtMiAwaDJNMiAxMC41aDFtMiAwaDFtMSAwaDJtMSAwaDFtNiAwaDhtMiAwaDFtMSAwaDFtMSAwaDFtMSAwaDFNNCAxMS41aDJtMSAwaDFtMiAwaDJtMyAwaDFtMSAwaDVtMiAwaDFtMyAwaDFtMiAwaDNtNCAwaDFNMyAxMi41aDFtMSAwaDJtMSAwaDFtMiAwaDJtMSAwaDRtMyAwaDFtMSAwaDFtMSAwaDNtMSAwaDNtMSAwaDZNMTAgMTMuNWg0bTEgMGgybTEgMGgxbTEgMGg0bTIgMGg0bTEgMGgzbTIgMGgxTTMgMTQuNWgxbTEgMGgxbTEgMGgybTEgMGgxbTEgMGgxbTEgMGgybTEgMGgzbTMgMGgxbTEgMGgzbTEgMGgybTEgMGgxbTIgMGgxbTEgMGgyTTMgMTUuNWgybTEgMGgxbTMgMGgxbTEgMGgxbTEgMGgxbTEgMGgzbTIgMGgxbTEgMGgxbTIgMGgxbTMgMGgzbTIgMGgyTTIgMTYuNWgxbTEgMGgybTEgMGgybTEgMGg0bTMgMGgybTMgMGgybTEgMGgxbTEgMGgxbTIgMGgxbTMgMGgxbTEgMGgyTTIgMTcuNWgxbTMgMGgxbTMgMGgxbTMgMGgxbTEgMGgybTMgMGgybTEgMGgzbTIgMGgxbTIgMGgzTTUgMTguNWgybTEgMGgxbTMgMGgybTQgMGgxbTIgMGgzbTQgMGgxbTEgMGgxbTEgMGgybTIgMGgxbTEgMGgxTTIgMTkuNWg0bTEgMGgxbTEgMGgzbTEgMGgxbTIgMGgybTMgMGgxbTEgMGgzbTEgMGgxbTMgMGg0bTIgMGgyTTMgMjAuNWgzbTEgMGg0bTEgMGgxbTIgMGgybTIgMGg4bTEgMGg0bTMgMGg0TTIgMjEuNWgzbTEgMGgybTIgMGgxbTUgMGg4bTEgMGgxbTIgMGgybTIgMGgxbTIgMGgybTEgMGgxTTIgMjIuNWgybTIgMGgxbTEgMGg1bTUgMGgxbTIgMGgxbTEgMGgxbTEgMGgxbTEgMGgybTMgMGg0TTIgMjMuNWgybTMgMGgxbTMgMGgybTEgMGgzbTIgMGgybTEgMGgxbTMgMGgxbTEgMGgxbTEgMGgxbTEgMGgybTEgMGgxbTEgMGgyTTQgMjQuNWgzbTEgMGgzbTEgMGgzbTMgMGgxbTEgMGg0bTMgMGgybTMgMGg0TTYgMjUuNWgxbTIgMGgxbTEgMGgybTEgMGgxbTEgMGgzbTEgMGgybTMgMGgzbTEgMGgybTEgMGgybTQgMGgxTTMgMjYuNWgxbTQgMGgxbTUgMGgxbTIgMGgybTEgMGg2bTIgMGgxbTMgMGgybTEgMGgxbTIgMGgxTTQgMjcuNWgybTUgMGgxbTUgMGgxbTEgMGgybTIgMGgxbTMgMGgybTEgMGgybTEgMGg2TTIgMjguNWgxbTEgMGgybTIgMGgxbTEgMGgzbTIgMGgxbTEgMGgybTEgMGgxbTMgMGgzbTUgMGgxbTIgMGgybTEgMGgxTTMgMjkuNWg1bTEgMGgzbTEgMGg0bTEgMGgybTEgMGgxbTEgMGgybTEgMGgzbTIgMGgxbTEgMGgzbTEgMGgxTTIgMzAuNWgybTQgMGgybTIgMGgybTEgMGgxbTEgMGgzbTEgMGg0bTEgMGgxbTMgMGg1bTEgMGgxTTEwIDMxLjVoMW0yIDBoMW0yIDBoMW0yIDBoMW0zIDBoMW0xIDBoMm0xIDBoMW0xIDBoMW0zIDBoMW0zIDBoMU0yIDMyLjVoN200IDBoMm0xIDBoMW0xIDBoMm0yIDBoMm0yIDBoMm0xIDBoMm0xIDBoMW0xIDBoNU0yIDMzLjVoMW01IDBoMW0xIDBoNG0xIDBoMW0xIDBoMW01IDBoMW0zIDBoMW0yIDBoMW0zIDBoMW0xIDBoMW0xIDBoMU0yIDM0LjVoMW0xIDBoM20xIDBoMW0zIDBoMm01IDBoMW0zIDBoM20xIDBoMW0yIDBoNm0xIDBoMk0yIDM1LjVoMW0xIDBoM20xIDBoMW0xIDBoMW0xIDBoMm0yIDBoMm0xIDBoMW0xIDBoMW0yIDBoMW0yIDBoMW0yIDBoMW0yIDBoNk0yIDM2LjVoMW0xIDBoM20xIDBoMW0yIDBoMW0xIDBoMW0xIDBoMm0xIDBoMW0yIDBoMm0xIDBoMW0xIDBoMW0yIDBoMm0zIDBoMW0zIDBoMU0yIDM3LjVoMW01IDBoMW0yIDBoMm0yIDBoMW0xIDBoMW0yIDBoMW0xIDBoM20yIDBoMW00IDBoM00yIDM4LjVoN20xIDBoNG01IDBoMW0zIDBoMW0xIDBoMW0xIDBoMW0yIDBoNm0xIDBoMiIvPjwvc3ZnPgo=';

/** The time the app scenes' "2 hours ago" counts from. */
export const NOW_MS = Date.UTC(2026, 9, 30, 12, 0);

export const laptop: admin.Passkey = {
  id: 'pk_laptop',
  name: 'Work laptop',
  createdAt: '2026-10-02T09:00:00.000Z',
  lastUsedAt: '2026-10-29T08:12:00.000Z',
};
export const phone: admin.Passkey = {
  id: 'pk_phone',
  name: 'Phone',
  createdAt: '2026-10-05T18:30:00.000Z',
  lastUsedAt: null,
};

/** The operator signed in on the "Your sign-in" scenes. */
export const me = {
  product,
  name: 'Olivia Owner',
  email: 'olivia.owner@example.test',
  roles: ['owner'],
  mode: 'system' as const,
};

/** The operators the reset scenes list, typed as the scene takes them (mutable role lists). */
export const operators: Parameters<typeof admin.OperatorsResetScene>[0]['operators'] = [
  {
    userId: 'u_olivia',
    name: 'Olivia Owner',
    email: 'olivia.owner@example.test',
    roles: ['owner'],
    status: 'active',
    twoFactorEnabled: true,
    lastActiveAt: '2026-10-30T09:40:00.000Z',
  },
  {
    userId: 'u_ana',
    name: 'Ana Rivera',
    email: 'ana.rivera@example.test',
    roles: ['support'],
    status: 'active',
    twoFactorEnabled: true,
    lastActiveAt: '2026-10-29T08:12:00.000Z',
  },
  {
    userId: 'u_tomas',
    name: 'Tomás Ibarra',
    email: 'tomas.ibarra@example.test',
    roles: ['support'],
    status: 'active',
    twoFactorEnabled: false,
    lastActiveAt: null,
  },
];

export const accountName = 'Rivera Studio';

export const claude: app.AiClient = {
  id: 'cl_claude',
  name: 'Claude',
  accounts: [accountName],
  connectedAt: '2026-10-12T09:00:00.000Z',
  lastActedAt: '2026-10-30T10:00:00.000Z',
};
export const editor: app.AiClient = {
  id: 'cl_editor',
  name: 'Cursor',
  accounts: [accountName, 'Home'],
  connectedAt: '2026-10-20T15:20:00.000Z',
  lastActedAt: null,
};

export const nightly: app.MemberKey = {
  id: 'key_nightly',
  name: 'Nightly export',
  prefix: 'bk_7Fq2',
  expiresAt: '2027-01-20T00:00:00.000Z',
  lastUsedAt: '2026-10-29T12:00:00.000Z',
};
export const oldScript: app.MemberKey = {
  id: 'key_old',
  name: 'Old script',
  prefix: 'bk_c4Lm',
  expiresAt: '2026-09-01T00:00:00.000Z',
  lastUsedAt: null,
};
