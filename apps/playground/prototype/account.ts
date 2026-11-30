// Account and privacy (v0.5, version B) as scenes and flows: consent (a language choice, the
// product's verification or the test method), the consents given and withdrawing one, devices,
// notification settings with quiet hours and push on this device, the in-app list, and privacy
// (a copy of the data in each state, deletion with its hold, cancel, a recent sign-in). Added in
// `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as app from '../app/src/prototype/views.ts';
import {
  cardCheck,
  consents,
  consentText,
  devices,
  kinds,
  notifications,
  now,
  privacy,
  quiet,
} from './data/account.ts';

type Scene = SceneInput<{ app: typeof app }>;
type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;

/** Taps do nothing in a scene. */
const tap = () => {};
const asking = { onConfirm: tap, onCancel: tap };

const consent = { text: consentText.en, onLocale: tap, about: 'Theo', onAgree: tap, onBack: tap };
const consentList = { consents, onWithdraw: tap, onBack: tap };
const deviceList = { devices, onRemove: tap, onAdd: tap, onBack: tap, now };
const settings = { kinds, onChannel: tap, quiet, onQuiet: tap, onSave: tap, onBack: tap };
const list = {
  items: notifications,
  onOpen: tap,
  onReadAll: tap,
  onSettings: tap,
  onBack: tap,
  now,
};
const priv = {
  export: { status: 'none' as const },
  onExport: tap,
  onDownload: tap,
  holdDays: privacy.holdDays,
  onDelete: tap,
  onCancelDeletion: tap,
  onBack: tap,
};

/** An account scene: its key and title prefixed, its props checked against its view. */
const view = <N extends keyof typeof app>(
  key: string,
  title: string,
  name: N,
  props: PropsOf<(typeof app)[N]>,
): Scene =>
  ({
    key: `member-${key}`,
    title: `Account · ${title}`,
    surface: 'app',
    view: name,
    props,
  }) as Scene;

export const accountScenes: Scene[] = [
  view('consent', 'consent, the test method (development)', 'ConsentView', {
    ...consent,
    testMethod: true,
  }),
  view('consent-es', 'consent, read in Spanish', 'ConsentView', {
    ...consent,
    text: consentText.es,
    testMethod: true,
  }),
  view('consent-product', "consent, the product's own check", 'ConsentView', {
    ...consent,
    verification: cardCheck,
  }),
  view('consent-not-verified', "consent, the check didn't pass", 'ConsentView', {
    ...consent,
    verification: cardCheck,
    error: 'notVerified',
  }),
  view('consents', 'consents given, one withdrawn', 'ConsentsView', consentList),
  view('consents-withdraw', 'withdrawing asks first', 'ConsentsView', {
    ...consentList,
    withdrawing: { ...asking, id: 'con-3' },
  }),
  view('consents-empty', 'no consent yet', 'ConsentsView', { ...consentList, consents: [] }),
  view('devices', 'devices in profile mode', 'DevicesView', deviceList),
  view('devices-remove', 'removing one asks first', 'DevicesView', {
    ...deviceList,
    removing: { ...asking, id: 'dev-1' },
  }),
  view('devices-remove-failed', "removing one didn't work", 'DevicesView', {
    ...deviceList,
    removing: { ...asking, id: 'dev-1', failed: true },
  }),
  view('devices-empty', 'no devices yet', 'DevicesView', { ...deviceList, devices: [] }),
  view('settings', 'notification settings with quiet hours', 'NotificationSettingsView', {
    ...settings,
    changed: true,
  }),
  view(
    'settings-saved',
    'notification settings saved, no quiet hours',
    'NotificationSettingsView',
    {
      ...settings,
      quiet: { ...quiet, on: false },
      saved: true,
    },
  ),
  view('settings-push', 'with push: off on this device, Turn on', 'NotificationSettingsView', {
    ...settings,
    push: { state: 'off', onTurnOn: tap },
  }),
  view('settings-push-blocked', 'with push: blocked on this device', 'NotificationSettingsView', {
    ...settings,
    push: { state: 'blocked', onTurnOn: tap },
  }),
  view('notifications', 'the list, unread and read', 'NotificationsView', list),
  view('notifications-empty', 'the list, empty', 'NotificationsView', { ...list, items: [] }),
  view('privacy', 'privacy, nothing asked yet', 'PrivacyView', priv),
  view('privacy-export-waiting', 'a copy being made', 'PrivacyView', {
    ...priv,
    export: { status: 'waiting' },
  }),
  view('privacy-export-ready', 'a copy ready to download', 'PrivacyView', {
    ...priv,
    export: { status: 'ready', expiresAt: privacy.expiresAt },
  }),
  view('privacy-export-expired', 'the last copy expired', 'PrivacyView', {
    ...priv,
    export: { status: 'expired', expiresAt: privacy.expiredAt },
  }),
  view('privacy-delete', 'deleting asks first, with the hold', 'PrivacyView', {
    ...priv,
    deleting: asking,
  }),
  view('privacy-held', 'deletion held, with its date and cancel', 'PrivacyView', {
    ...priv,
    deletion: { holdUntil: privacy.holdUntil },
  }),
  view('privacy-sign-in', 'a recent sign-in needed', 'PrivacyView', {
    ...priv,
    signInAgain: { onSignIn: tap, onClose: tap },
  }),
];

export const accountFlows: Flow[] = [
  {
    key: 'member-consent',
    title: 'Give consent, and withdraw it',
    steps: [
      { scene: 'member-consent', caption: 'The legal text, the check, and “I agree”.' },
      { scene: 'member-consent-es', caption: 'Read in another language that has the text.' },
      { scene: 'member-consents', caption: 'Each consent says who gave it and when.' },
      { scene: 'member-consents-withdraw', caption: 'Withdrawing says what it stops, first.' },
    ],
  },
  {
    key: 'member-notifications',
    title: 'Read notifications and choose how they arrive',
    steps: [
      { scene: 'member-notifications', caption: 'Unread messages carry a dot.' },
      { scene: 'member-settings', caption: 'Channels per kind, and quiet hours.' },
      { scene: 'member-settings-saved', caption: 'Saved: the action bar says so.' },
    ],
  },
  {
    key: 'member-privacy',
    title: 'Get a copy of the data, then delete the account',
    steps: [
      { scene: 'member-privacy', caption: 'Ask for a copy, or delete the account.' },
      { scene: 'member-privacy-export-waiting', caption: 'The copy is made; an email says when.' },
      { scene: 'member-privacy-export-ready', caption: 'Download it until its date.' },
      { scene: 'member-privacy-delete', caption: 'Deleting asks first, naming the hold.' },
      { scene: 'member-privacy-held', caption: 'During the hold, keep the account.' },
    ],
  },
];
