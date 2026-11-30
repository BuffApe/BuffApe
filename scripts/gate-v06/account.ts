// The gate's password step: the member, who reads Spanish, asks for a code; it comes by email in
// Spanish; the code sets a new password, which ends the old sign-in, and the new one signs in.
import { MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { check, type Result, result } from '../gate-v05/result.ts';
import { type Stack, until } from './stack.ts';

const NEW_PASSWORD = 'a-new-made-up-password-2468';

/** 10. A member resets their password with an emailed code. */
export async function passwordReset(s: Stack): Promise<Result> {
  const r = result();
  const { email } = MINIMAL.member;
  const origin = { origin: s.t.app.env.APE_APP_URL };
  const asked = await s.call('POST', '/v1/auth/email-otp/request-password-reset', origin, {
    email,
  });
  const nobody = await s.call('POST', '/v1/auth/email-otp/request-password-reset', origin, {
    email: 'nobody@example.test',
  });
  check(r, asked.status === 200 && nobody.status === 200, 'both addresses answer alike');
  const mail = await until(
    async () =>
      s.t.app.outbox.find((m) => m.to === email && m.template === 'emails.passwordResetCode'),
    (m) => Boolean(m),
    15_000,
  );
  r.measured.email = { subject: mail?.subject };
  const code = mail?.text.match(/\b\d{6}\b/)?.[0] ?? '';
  check(r, code.length === 6, 'a six-digit code comes by email');
  check(r, !s.t.app.outbox.some((m) => m.to === 'nobody@example.test'), 'nobody else gets one');
  const old = await s.member('GET', '/v1/me');
  check(r, old.status === 200, 'signed in before');
  const reset = await s.call('POST', '/v1/auth/email-otp/reset-password', origin, {
    email,
    otp: code,
    password: NEW_PASSWORD,
  });
  check(r, reset.status === 200, `the reset answered ${reset.status}`);
  const after = await s.member('GET', '/v1/me');
  r.measured.oldSession = after.status;
  check(r, after.status === 401, 'the reset ends the old sign-in');
  check(r, (await s.signIn(NEW_PASSWORD)) === 200, 'the new password signs in');
  check(r, (await s.signIn()) !== 200, 'the old password no longer does');
  return r;
}
