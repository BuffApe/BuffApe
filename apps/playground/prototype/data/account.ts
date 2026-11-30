// Synthetic data for the member's account screens (version B): the made-up Rivera family (Ana
// and Luis, with Mia and Theo), its consent text in English and Spanish, consents, devices,
// notification kinds and in-app messages. Every name, device and text is invented.
import type * as app from '../../app/src/prototype/views.ts';

type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;
type ConsentItem = PropsOf<typeof app.ConsentsView>['consents'][number];
type DeviceItem = PropsOf<typeof app.DevicesView>['devices'][number];
type KindItem = PropsOf<typeof app.NotificationSettingsView>['kinds'][number];
type Item = PropsOf<typeof app.NotificationsView>['items'][number];

/** The scenes' "now": 12 October 2026, 16:00 UTC, so times read the same in every snapshot. */
export const now = Date.UTC(2026, 9, 12, 16, 0);
const at = (iso: string) => Date.parse(iso);

export const consentText = {
  en: {
    title: 'Permission for a child to use Notes',
    body: 'Notes keeps the notes a child writes, and how they use the app, so it can help them learn.\n\nWe never sell this data, and we never show it to anyone outside the family. You can ask for a copy, or delete it, at any time.\n\nBy agreeing, you confirm you are this child’s parent or guardian.',
    locale: 'en',
    locales: ['en', 'es'],
  },
  es: {
    title: 'Permiso para que un niño use Notes',
    body: 'Notes guarda las notas que escribe el niño y cómo usa la aplicación, para ayudarle a aprender.\n\nNunca vendemos estos datos ni los mostramos a nadie fuera de la familia. Puedes pedir una copia o eliminarlos cuando quieras.\n\nAl aceptar, confirmas que eres el padre, la madre o el tutor de este niño.',
    locale: 'es',
    locales: ['en', 'es'],
  },
};

/** The product's own verification method, in its words (a made-up card check). */
export const cardCheck =
  'Notes checks a card for 0.00 to confirm a grown-up is agreeing. Nothing is charged, and no card details are kept.';

export const consents: ConsentItem[] = [
  {
    id: 'con-3',
    label: 'Permission for a child',
    about: 'Theo',
    required: true,
    givenBy: 'Luis Rivera',
    givenAt: '2026-10-04T18:20:00Z',
  },
  {
    id: 'con-2',
    label: 'Permission for a child',
    about: 'Mia',
    required: true,
    givenBy: 'Ana Rivera',
    givenAt: '2026-09-02T17:35:00Z',
  },
  {
    id: 'con-1',
    label: 'Weekly progress emails',
    required: false,
    givenBy: 'Ana Rivera',
    givenAt: '2026-09-02T17:30:00Z',
    withdrawnBy: 'Ana Rivera',
    withdrawnAt: '2026-09-28T07:45:00Z',
  },
];

export const devices: DeviceItem[] = [
  {
    id: 'dev-1',
    name: 'Kitchen tablet',
    profiles: ['Mia', 'Theo'],
    lastSeenAt: '2026-10-12T14:05:00Z',
  },
  { id: 'dev-2', name: 'Mia’s laptop', profiles: ['Mia'], lastSeenAt: '2026-10-11T19:30:00Z' },
  { id: 'dev-3', name: 'Ana’s phone', profiles: ['Mia', 'Theo'], lastSeenAt: null, current: true },
];

export const kinds: KindItem[] = [
  {
    key: 'weekly_report',
    label: 'Weekly report',
    channels: ['email', 'push', 'in-app'],
    off: ['push'],
  },
  { key: 'note_shared', label: 'A note shared with you', channels: ['push', 'in-app'], off: [] },
];

export const quiet = { on: true, from: '21:00', to: '07:00', timeZone: 'America/New_York' };

export const notifications: Item[] = [
  {
    id: 'n-4',
    title: 'Theo shared a note with you',
    body: 'Spelling words for Friday',
    at: at('2026-10-12T15:52:00Z'),
    read: false,
  },
  {
    id: 'n-3',
    title: 'Mia’s weekly report is ready',
    body: 'Five notes this week, and two new topics.',
    at: at('2026-10-12T13:00:00Z'),
    read: false,
    icon: 'chart-column',
  },
  {
    id: 'n-2',
    title: 'A device was set up',
    body: 'Kitchen tablet can now be used by Mia and Theo.',
    at: at('2026-10-11T19:10:00Z'),
    read: true,
    icon: 'users',
  },
  {
    id: 'n-1',
    title: 'Theo’s weekly report is ready',
    at: at('2026-10-02T13:00:00Z'),
    read: true,
    icon: 'chart-column',
  },
];

export const privacy = {
  holdDays: 14,
  /** A copy asked for on the 12th is downloadable for the product's 7 days. */
  expiresAt: '2026-10-19T16:00:00Z',
  expiredAt: '2026-09-21T09:00:00Z',
  holdUntil: '2026-10-26T16:00:00Z',
};
