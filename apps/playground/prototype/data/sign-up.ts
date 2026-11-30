/**
 * Made-up data for E2's sign-up and sign-in scenes: Kai, a new person signing up, and Sign in with
 * Apple and Google as Admin › Services rows. No real keys, IDs or addresses.
 */
import type { ServiceFieldRow, ServiceRow } from '../../admin/src/prototype/views.ts';
import { ANA } from './content.ts';
import { resend } from './services.ts';

export const newcomer = { name: 'Kai Moreno', email: 'kai.moreno@example.test' };
/** An address with no account, for recovery's answer (the same as for one with an account). */
export const unknownEmail = 'nobody.here@example.test';

const plain = (key: string, label: string, value: string | null) =>
  ({
    key,
    label,
    secret: false,
    optional: false,
    value,
    set: value !== null,
  }) satisfies ServiceFieldRow;
const secret = (key: string, label: string, set: boolean) =>
  ({ key, label, secret: true, optional: false, value: null, set }) satisfies ServiceFieldRow;

const L = 'admin.services.fields';

/** Sign in with Apple, set up; on or off as given. */
const apple = (on: boolean): ServiceRow => ({
  key: 'apple',
  channel: 'sign-in',
  label: 'admin.services.names.apple',
  on,
  fields: [
    plain('servicesId', `${L}.apple.servicesId`, 'test.example.playground.signin'),
    plain('teamId', `${L}.apple.teamId`, 'TEAM123456'),
    plain('keyId', `${L}.apple.keyId`, 'KEY9876543'),
    secret('privateKey', `${L}.apple.privateKey`, true),
  ],
  lastTest: { at: '2026-10-20T15:02:00.000Z', ok: true, reason: null },
  changedAt: '2026-10-20T15:00:00.000Z',
  changedBy: ANA,
});

/** Sign in with Google, set up; on or off as given. */
const google = (on: boolean): ServiceRow => ({
  key: 'google',
  channel: 'sign-in',
  label: 'admin.services.names.google',
  on,
  fields: [
    plain('clientId', `${L}.google.clientId`, '000000000000-playground.apps.example.test'),
    secret('clientSecret', `${L}.google.clientSecret`, true),
  ],
  lastTest: on ? { at: '2026-10-20T15:10:00.000Z', ok: true, reason: null } : null,
  changedAt: '2026-10-20T15:08:00.000Z',
  changedBy: ANA,
});

/** Both set up, neither on yet: people sign in with email and a password only. */
export const signInOff: ServiceRow[] = [resend, apple(false), google(false)];
/** Both on and passing. */
export const signInOn: ServiceRow[] = [resend, apple(true), google(true)];
/** Google's page while Apple is off. */
export const googleOff = google(false);
