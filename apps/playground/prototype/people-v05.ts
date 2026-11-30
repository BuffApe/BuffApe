// BuffCore's account tabs for v0.5 (version C, "People, v0.5") as scenes and a flow, with the
// synthetic family in `data/people-v05.ts`: Devices (removing one asks first), Consent (read
// only), Privacy (export, delete with its hold, cancel) and Messages (the delivery log), each
// with its empty state and a failure. Added to the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  consents,
  deletionHeld,
  devices,
  displayId,
  exportFailed,
  exportReady,
  exportRunning,
  messages,
  profileDeletions,
} from './data/people-v05.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const devicesTab = { displayId, devices, onRemove: tap };
const privacyTab = {
  displayId,
  requests: [],
  exportDays: 7,
  holdDays: 14,
  onExport: tap,
  onDownload: tap,
  onDelete: tap,
  onCancel: tap,
};

export const peopleV05Scenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'account-devices',
    title: 'People › Account › Devices · three devices, one not used yet',
    surface: 'admin',
    view: 'AccountDevicesTab',
    props: devicesTab,
  },
  {
    key: 'account-devices-empty',
    title: 'People › Account › Devices · none in profile mode',
    surface: 'admin',
    view: 'AccountDevicesTab',
    props: { ...devicesTab, devices: [] },
  },
  {
    key: 'account-devices-remove-asking',
    title: 'People › Account › Devices · removing one asks first',
    surface: 'admin',
    view: 'AccountDevicesTab',
    props: { ...devicesTab, removing: 'dev-1' },
  },
  {
    key: 'account-devices-remove-failed',
    title: 'People › Account › Devices · removing one failed: why, and try again',
    surface: 'admin',
    view: 'AccountDevicesTab',
    props: { ...devicesTab, removing: 'dev-1', failed: true },
  },
  {
    key: 'account-consent',
    title: 'People › Account › Consent · given for the account and each profile, one withdrawn',
    surface: 'admin',
    view: 'AccountConsentTab',
    props: { displayId, consents },
  },
  {
    key: 'account-consent-empty',
    title: 'People › Account › Consent · none recorded yet',
    surface: 'admin',
    view: 'AccountConsentTab',
    props: { displayId, consents: [] },
  },
  {
    key: 'account-consent-unreadable',
    title: 'People › Account › Consent · the list couldn’t be read',
    surface: 'admin',
    view: 'AccountConsentTab',
    props: { displayId, consents: [], unreadable: true },
  },
  {
    key: 'account-privacy-empty',
    title: 'People › Account › Privacy · nothing asked yet',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: privacyTab,
  },
  {
    key: 'account-privacy-export-asking',
    title: 'People › Account › Privacy · exporting asks first',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, asking: 'export' },
  },
  {
    key: 'account-privacy-export-running',
    title: 'People › Account › Privacy · an export being made',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, requests: exportRunning },
  },
  {
    key: 'account-privacy-export-ready',
    title: 'People › Account › Privacy · an export ready to download (a recorded read)',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, requests: exportReady },
  },
  {
    key: 'account-privacy-export-failed',
    title: 'People › Account › Privacy · an export that couldn’t be made',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, requests: exportFailed },
  },
  {
    key: 'account-privacy-delete-asking',
    title: 'People › Account › Privacy · deleting the account asks first',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, asking: 'delete' },
  },
  {
    key: 'account-privacy-delete-held',
    title: 'People › Account › Privacy · the account’s deletion held until its date',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, requests: deletionHeld },
  },
  {
    key: 'account-privacy-cancel-asking',
    title: 'People › Account › Privacy · cancelling the deletion asks first',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, requests: deletionHeld, cancelling: 'req-3' },
  },
  {
    key: 'account-privacy-profiles',
    title: 'People › Account › Privacy · a profile deleted, another’s deletion cancelled',
    surface: 'admin',
    view: 'AccountPrivacyTab',
    props: { ...privacyTab, requests: profileDeletions },
  },
  {
    key: 'account-messages',
    title: 'People › Account › Messages · every outcome on every channel',
    surface: 'admin',
    view: 'AccountMessagesTab',
    props: { displayId, messages },
  },
  {
    key: 'account-messages-empty',
    title: 'People › Account › Messages · nothing sent yet',
    surface: 'admin',
    view: 'AccountMessagesTab',
    props: { displayId, messages: [] },
  },
  {
    key: 'account-messages-unreadable',
    title: 'People › Account › Messages · the log couldn’t be read',
    surface: 'admin',
    view: 'AccountMessagesTab',
    props: { displayId, messages: [], unreadable: true },
  },
];

export const peopleV05Flows: Flow[] = [
  {
    key: 'account-privacy',
    title: 'Export an account’s data, then delete it and cancel',
    steps: [
      { scene: 'account-privacy-empty', caption: 'Nothing asked yet: export or delete.' },
      {
        scene: 'account-privacy-export-asking',
        caption: 'Exporting says what it makes and keeps.',
      },
      { scene: 'account-privacy-export-running', caption: 'The export is being made.' },
      { scene: 'account-privacy-export-ready', caption: 'Ready: downloading it is recorded.' },
      {
        scene: 'account-privacy-delete-asking',
        caption: 'Deleting says what stops now and what goes later.',
      },
      {
        scene: 'account-privacy-delete-held',
        caption: 'The account waits out its hold, with its date.',
      },
      {
        scene: 'account-privacy-cancel-asking',
        caption: 'Cancelling during the hold brings it back.',
      },
    ],
  },
];
