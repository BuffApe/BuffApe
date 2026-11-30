// BuffCore's Admin › Services (v0.5, version D) as scenes and a flow, with the synthetic services
// in `data/services.ts`: the list by channel in each status, a channel with nothing on, a
// service's settings (a secret shown only as set, and replacing it), turning on and off asking
// first, a test's result, and SMTP (its security a choice, its note, one email service on at a
// time). Added to the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  apns,
  fcm,
  fcmOff,
  names,
  nothingOn,
  pushOff,
  resend,
  services,
  smtpFailed,
  smtpOff,
  smtpPassed,
  smtpTaken,
} from './data/services.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const list = { services, production: false, onOpen: tap };
const page = {
  names,
  edits: {},
  replacing: [],
  onField: tap,
  onReplace: tap,
  onKeep: tap,
  onSave: tap,
  onTest: tap,
  onOn: tap,
  onOff: tap,
  onBack: tap,
};

export const servicesScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'services',
    title: 'Services · every status: passed, not tested, failed, off',
    surface: 'admin',
    view: 'ServicesView',
    props: list,
  },
  {
    key: 'services-nothing-on',
    title: 'Services · a new product in development: nothing set, nothing on',
    surface: 'admin',
    view: 'ServicesView',
    props: { ...list, services: nothingOn },
  },
  {
    key: 'services-production-push-off',
    title: 'Services · production with no push service on: its messages fail',
    surface: 'admin',
    view: 'ServicesView',
    props: { ...list, services: pushOff, production: true },
  },
  {
    key: 'services-smtp-off',
    title: 'Services › SMTP · off, not set up: its security a choice, its note under its name',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: smtpOff },
  },
  {
    key: 'services-smtp-passed',
    title: 'Services › SMTP · on through STARTTLS, test passed; the password set',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: smtpPassed },
  },
  {
    key: 'services-smtp-failed',
    title: 'Services › SMTP · test failed, with the server’s reply',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: smtpFailed },
  },
  {
    key: 'services-smtp-channel-taken',
    title: 'Services › SMTP · set up, but Resend is on: one email service at a time',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: smtpTaken, takenBy: 'admin.services.names.resend' },
  },
  {
    key: 'service-resend',
    title: 'Services › Resend · test passed; the API key set, the webhook secret not',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: resend },
  },
  {
    key: 'service-resend-replacing',
    title: 'Services › Resend · replacing the API key, unsaved',
    surface: 'admin',
    view: 'ServiceView',
    props: {
      ...page,
      service: resend,
      replacing: ['apiKey'],
      edits: { apiKey: 're_new_made_up_key' },
    },
  },
  {
    key: 'service-fcm',
    title: 'Services › FCM · on, not tested yet',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: fcm },
  },
  {
    key: 'service-fcm-testing',
    title: 'Services › FCM · a test running',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: fcm, testing: true },
  },
  {
    key: 'service-apns-failed',
    title: 'Services › APNs · test failed, with what Apple said',
    surface: 'admin',
    view: 'ServiceView',
    props: { ...page, service: apns },
  },
  {
    key: 'service-turn-on-asking',
    title: 'Services › FCM · turning on asks first',
    surface: 'admin',
    view: 'ServiceAsking',
    props: { ...page, service: fcmOff, alone: false, production: false },
  },
  {
    key: 'service-turn-off-asking',
    title: 'Services › Resend · turning off the only email service in production asks first',
    surface: 'admin',
    view: 'ServiceAsking',
    props: { ...page, service: resend, alone: true, production: true },
  },
];

export const servicesFlows: Flow[] = [
  {
    key: 'set-up-a-service',
    title: 'Check the services, test one, and turn one on and off',
    steps: [
      {
        scene: 'services',
        caption: 'Each service by channel, with its status from the last test.',
      },
      {
        scene: 'service-fcm',
        caption: 'FCM is on but not tested: it isn’t shown as working.',
      },
      { scene: 'service-fcm-testing', caption: 'A test sends to the Owner’s own devices.' },
      {
        scene: 'service-apns-failed',
        caption: 'A failed test shows when, and what the provider said.',
      },
      {
        scene: 'service-resend-replacing',
        caption: 'A secret is only ever “set”; a new value replaces it.',
      },
      {
        scene: 'services-smtp-channel-taken',
        caption: 'Email sends through one service at a time: SMTP waits until Resend is off.',
      },
      { scene: 'service-turn-on-asking', caption: 'Turning a service on asks first.' },
      {
        scene: 'service-turn-off-asking',
        caption: 'Turning off the only email service in production says every email fails.',
      },
      {
        scene: 'services-production-push-off',
        caption: 'In production, a channel with nothing on says its messages fail.',
      },
    ],
  },
];
