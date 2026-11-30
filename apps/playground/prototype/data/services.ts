/**
 * Synthetic services for the Admin › Services scenes: Resend and SMTP for email; FCM, APNs and web
 * push for push, in each status. Made up: no real keys, projects or addresses. A secret field says
 * only whether it is set.
 */
import type { ServiceFieldRow, ServiceRow } from '../../admin/src/prototype/views.ts';
import { ANA } from './content.ts';

export { names } from './content.ts';

const plain = (key: string, label: string, value: string | null, optional = false) =>
  ({ key, label, secret: false, optional, value, set: value !== null }) satisfies ServiceFieldRow;
const secret = (key: string, label: string, set: boolean, optional = false) =>
  ({ key, label, secret: true, optional, value: null, set }) satisfies ServiceFieldRow;

const L = 'admin.services.fields';

const resendFields = (set: boolean) => [
  plain('from', `${L}.resend.from`, set ? 'Playground <hello@mail.example.test>' : null),
  secret('apiKey', `${L}.resend.apiKey`, set),
  secret('webhookSecret', `${L}.resend.webhookSecret`, false, true),
];
const smtpFields = (set: boolean) => [
  plain('host', `${L}.smtp.host`, set ? 'smtp.mail.example.test' : null),
  plain('port', `${L}.smtp.port`, set ? '587' : null),
  {
    ...plain('security', `${L}.smtp.security`, set ? 'starttls' : null),
    choices: ['tls', 'starttls', 'none'],
  },
  plain('user', `${L}.smtp.user`, set ? 'playground' : null, true),
  secret('password', `${L}.smtp.password`, set, true),
  plain('from', `${L}.smtp.from`, set ? 'Playground <hello@mail.example.test>' : null),
  plain('replyTo', `${L}.smtp.replyTo`, null, true),
];
const fcmFields = [
  plain('projectId', `${L}.fcm.projectId`, 'playground-demo-1234'),
  secret('serviceAccount', `${L}.fcm.serviceAccount`, true),
];
const apnsFields = [
  plain('keyId', `${L}.apns.keyId`, 'AB12CD34EF'),
  plain('teamId', `${L}.apns.teamId`, 'TEAM123456'),
  plain('bundleId', `${L}.apns.bundleId`, 'test.example.playground'),
  secret('privateKey', `${L}.apns.privateKey`, true),
];
const webFields = [
  plain('subject', `${L}.web.subject`, null),
  plain('publicKey', `${L}.web.publicKey`, null),
  secret('privateKey', `${L}.web.privateKey`, false),
];

/** Resend on, its test passed. */
export const resend: ServiceRow = {
  key: 'resend',
  channel: 'email',
  label: 'admin.services.names.resend',
  on: true,
  fields: resendFields(true),
  lastTest: { at: '2026-10-11T16:42:00.000Z', ok: true, reason: null },
  changedAt: '2026-10-11T16:40:00.000Z',
  changedBy: ANA,
};
/** SMTP off and never set up: its security a choice, its note under its name. */
export const smtpOff: ServiceRow = {
  key: 'smtp',
  channel: 'email',
  label: 'admin.services.names.smtp',
  note: 'admin.services.notes.smtp',
  on: false,
  fields: smtpFields(false),
  lastTest: null,
  changedAt: null,
  changedBy: null,
};
/** SMTP on through STARTTLS, its test passed. */
export const smtpPassed: ServiceRow = {
  ...smtpOff,
  on: true,
  fields: smtpFields(true),
  lastTest: { at: '2026-11-01T10:12:00.000Z', ok: true, reason: null },
  changedAt: '2026-11-01T10:10:00.000Z',
  changedBy: ANA,
};
/** SMTP on, its test failed with the server's reply. */
export const smtpFailed: ServiceRow = {
  ...smtpPassed,
  lastTest: {
    at: '2026-11-01T10:14:00.000Z',
    ok: false,
    reason: "SMTP didn't send the email (Invalid login: 535 5.7.8 Authentication failed)",
  },
};
/** SMTP set up and off while Resend is on: email sends through one service at a time. */
export const smtpTaken: ServiceRow = { ...smtpPassed, on: false };

/** FCM on, never tested. */
export const fcm: ServiceRow = {
  key: 'fcm',
  channel: 'push',
  label: 'admin.services.names.fcm',
  on: true,
  fields: fcmFields,
  lastTest: null,
  changedAt: '2026-10-12T09:15:00.000Z',
  changedBy: ANA,
};
/** APNs on, its test failed with what Apple said. */
export const apns: ServiceRow = {
  key: 'apns',
  channel: 'push',
  label: 'admin.services.names.apns',
  on: true,
  fields: apnsFields,
  lastTest: { at: '2026-10-12T09:31:00.000Z', ok: false, reason: '403 InvalidProviderToken' },
  changedAt: '2026-10-12T09:30:00.000Z',
  changedBy: '01928c6e-3000-7000-8000-0000000000ff',
};
/** Web push off, never set up (its keys are made when first turned on). */
export const web: ServiceRow = {
  key: 'web',
  channel: 'push',
  label: 'admin.services.names.web',
  on: false,
  fields: webFields,
  lastTest: null,
  changedAt: null,
  changedBy: null,
};

/** Every status at once. */
export const services: ServiceRow[] = [resend, smtpOff, fcm, apns, web];

/** A new product: nothing set, nothing on. */
export const nothingOn: ServiceRow[] = [
  {
    ...resend,
    on: false,
    fields: resendFields(false),
    lastTest: null,
    changedAt: null,
    changedBy: null,
  },
  smtpOff,
  { ...fcm, on: false, fields: fcmFields.map((f) => ({ ...f, value: null, set: false })) },
  {
    ...apns,
    on: false,
    lastTest: null,
    fields: apnsFields.map((f) => ({ ...f, value: null, set: false })),
  },
  web,
].map((s) => ({ ...s, changedAt: null, changedBy: null }));

/** In production: email on and passing, every push service off. */
export const pushOff: ServiceRow[] = [
  resend,
  smtpOff,
  { ...fcm, on: false, lastTest: { at: '2026-10-12T09:20:00.000Z', ok: true, reason: null } },
  { ...apns, on: false },
  web,
];

/** FCM off with its settings kept, ready to turn on. */
export const fcmOff: ServiceRow = { ...fcm, on: false };
