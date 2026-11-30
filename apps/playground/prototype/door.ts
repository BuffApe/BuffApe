// The user door (BuffApe's request): a member's AI clients, the page that asks them to allow one,
// and the API keys they make for their own account (W16, approved 2026-10-30); the Settings row
// into them, and what a client asked first answered among the notifications (W18, prototypes until
// the owner approves them). App screens at phone width. Added to the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as app from '../app/src/prototype/views.ts';
import { languages, member } from './data/member.ts';
import { accountName, claude, editor, NOW_MS, nightly, oldScript } from './data/passkeys.ts';

type Scene = SceneInput<{ app: typeof app }>;
type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;

/** Taps do nothing in a scene. */
const tap = () => {};
const asking = { onConfirm: tap, onCancel: tap };

const clients = { accountName, onRevoke: tap, onKeys: tap, onBack: tap, now: NOW_MS } as const;
const consent = {
  client: { name: 'Claude', redirectHost: 'claude.ai' },
  person: { name: member.name, email: member.email },
  accounts: [{ id: 'a_studio', name: accountName }],
  accountId: 'a_studio',
  onAccount: tap,
  onAllow: tap,
  onDeny: tap,
} as const;
const keys = {
  accountName,
  keys: [],
  onNew: tap,
  onRevoke: tap,
  onBack: tap,
  now: NOW_MS,
} as const;
const draft = {
  name: '',
  days: '90',
  onName: tap,
  onDays: tap,
  onMake: tap,
  onClose: tap,
} as const;

/** Settings, with the row into the door (W18's drawing). */
const settings = {
  languages,
  locale: 'en',
  onLocale: tap,
  mode: 'system',
  onMode: tap,
  email: member.email,
  onSignOut: tap,
  onBack: tap,
  onAiClients: tap,
} as const;

/** What Claude asked first, waiting in the member's notifications (W18's drawing). */
const asked = (minutes: number) => new Date(NOW_MS - minutes * 60_000).toISOString();
const asks = [
  { id: 'ask-1', by: 'Claude', action: 'Delete a note', account: accountName, at: asked(4) },
  {
    id: 'ask-2',
    by: 'Nightly export',
    action: 'Invite a member',
    account: accountName,
    at: asked(52),
  },
];
const notifications = {
  items: [
    {
      id: 'n-ask-1',
      title: 'Claude asks first',
      body: 'Claude wants to: Delete a note. Approve or decline it here.',
      at: NOW_MS - 4 * 60_000,
      read: false,
    },
    {
      id: 'n-1',
      title: 'Your weekly summary is ready',
      body: 'Five notes this week.',
      at: NOW_MS - 26 * 3_600_000,
      read: true,
    },
  ],
  asks,
  onOpen: tap,
  onReadAll: tap,
  onSettings: tap,
  onBack: tap,
  onApprove: tap,
  onDecline: tap,
  now: NOW_MS,
};

/** A door scene: its props checked against its view. */
const view = <N extends keyof typeof app>(
  key: string,
  title: string,
  name: N,
  props: PropsOf<(typeof app)[N]>,
): Scene => ({ key, title, surface: 'app', view: name, props }) as Scene;

export const doorScenes: Scene[] = [
  view(
    'settings-ai-clients',
    'Settings · the row into AI clients and keys',
    'SettingsView',
    settings,
  ),
  view(
    'notifications-ask',
    'Notifications · an AI client and a key asking first, answered here',
    'NotificationsView',
    notifications,
  ),
  view('ai-clients-none', 'AI clients · none connected', 'ClientsView', {
    ...clients,
    clients: [],
  }),
  view('ai-clients-two', 'AI clients · two: what each can do, when it last acted', 'ClientsView', {
    ...clients,
    clients: [claude, editor],
  }),
  view('ai-clients-revoking', 'AI clients · asking before disconnecting one', 'ClientsView', {
    ...clients,
    clients: [claude, editor],
    revoking: { id: claude.id, ...asking },
  }),
  view(
    'ai-consent',
    'Allow an AI client · who asks, what it can do, the account',
    'ClientConsentView',
    consent,
  ),
  view(
    'ai-consent-two-accounts',
    'Allow an AI client · a member of two accounts picks one',
    'ClientConsentView',
    {
      ...consent,
      accounts: [
        { id: 'a_studio', name: accountName },
        { id: 'a_home', name: 'Home' },
      ],
    },
  ),
  view(
    'ai-consent-failed',
    'Allow an AI client · the answer did not go through',
    'ClientConsentView',
    {
      ...consent,
      failed: true,
    },
  ),
  view(
    'ai-consent-broken',
    'Allow an AI client · a link that names no client',
    'ClientConsentView',
    {
      ...consent,
      client: null,
    },
  ),
  view('my-keys-none', 'API keys · none yet', 'KeysView', keys),
  view('my-keys-list', 'API keys · two, one expired', 'KeysView', {
    ...keys,
    keys: [nightly, oldScript],
  }),
  view('my-keys-new', 'API keys · making one: a name and how long it works', 'KeysView', {
    ...keys,
    keys: [nightly],
    draft,
  }),
  view('my-keys-once', 'API keys · the new key, shown once', 'KeysView', {
    ...keys,
    keys: [nightly],
    once: {
      name: 'Backup job',
      secret: 'bk_Zr81pQ4mK9tWc2LxN7vHb5dJs3YfGa8RuE6oTn1ZkMaQ',
      expiresAt: '2027-01-28T00:00:00.000Z',
      onCopy: tap,
      onDone: tap,
    },
  }),
  view('my-keys-revoking', 'API keys · asking before revoking one', 'KeysView', {
    ...keys,
    keys: [nightly, oldScript],
    revoking: { id: nightly.id, ...asking },
  }),
];

export const doorFlows: Flow[] = [
  {
    key: 'ai-client-allowed',
    title: 'A member lets their AI client act for them',
    steps: [
      { scene: 'ai-consent', caption: 'The client asks; the page says what it can and can’t do.' },
      { scene: 'ai-clients-two', caption: 'Afterwards it is listed, with when it last acted.' },
      { scene: 'ai-clients-revoking', caption: 'Disconnecting asks first.' },
    ],
  },
  {
    key: 'member-answers-ask',
    title: 'A member answers what their AI client asked first',
    steps: [
      { scene: 'settings-ai-clients', caption: 'Settings has the way in to AI clients and keys.' },
      {
        scene: 'notifications-ask',
        caption: 'A call that waits for them shows first among their notifications.',
      },
    ],
  },
  {
    key: 'member-api-key',
    title: 'A member makes an API key',
    steps: [
      { scene: 'my-keys-none', caption: 'No keys yet.' },
      { scene: 'my-keys-new', caption: 'A name and how long it works.' },
      { scene: 'my-keys-once', caption: 'The key is shown once, with a way to copy it.' },
      { scene: 'my-keys-revoking', caption: 'Revoking asks first.' },
    ],
  },
];
