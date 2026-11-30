// The gate's family steps: a member adds a profile and consents for it (the test method, the text
// read in Spanish); then pairs a second browser as a device, which picks the profile and opens the
// gate. Each answers what it measured.
import { MINIMAL } from '../../packages/modules/src/identity/index.ts';
import { PROFILES } from '../../packages/modules/src/profiles/seeds.ts';
import { check, type Result, result } from './result.ts';
import type { Stack } from './stack.ts';

const ACCOUNT = MINIMAL.account.id;
export const PIN = '2468';

/** What the family steps leave for the others: the profile, and the paired device's grant. */
export interface Family {
  profileId: string;
  secret: string;
}

/** 1. The member signs in, adds a managed profile and consents for it, read in Spanish. */
export async function profileAndConsent(s: Stack): Promise<Result & { profileId?: string }> {
  const r = result();
  check(r, (await s.signIn()) === 200, 'the member signs in');
  const added = await s.member('POST', `/v1/accounts/${ACCOUNT}/profiles`, {
    displayName: 'Rio Example',
    locale: 'es',
  });
  check(r, added.status === 200, `adding a profile answered ${added.status}`);
  const profileId: string = added.json?.id;
  r.measured.profile = added.json?.displayId;

  const text = await s.member('GET', '/v1/legal/consent.family?locale=es');
  r.measured.text = {
    locale: text.json?.locale,
    title: text.json?.title,
    locales: text.json?.locales,
  };
  check(r, text.json?.locale === 'es', 'the legal text is read in Spanish');
  const given = await s.member('POST', `/v1/accounts/${ACCOUNT}/consents`, {
    kind: 'family',
    profileId,
    method: 'test',
    text: { locale: 'es', versionNo: text.json?.versionNo },
  });
  check(r, given.status === 200, `giving consent answered ${given.status}`);
  r.measured.consent = given.json && {
    kind: given.json.kind,
    method: given.json.method,
    locale: given.json.text?.locale ?? given.json.locale,
  };
  const listed = await s.member('GET', `/v1/accounts/${ACCOUNT}/consents`);
  const records = (listed.json?.items ?? []) as { profileId: string | null }[];
  check(
    r,
    records.some((c) => c.profileId === profileId),
    'the consent is listed',
  );
  return { ...r, profileId };
}

/** 2. A code pairs a second browser; it lists the consented profile, acts as it, and the gate opens. */
export async function pairAndGate(
  s: Stack,
  profileId: string,
): Promise<Result & { secret?: string }> {
  const r = result();
  const pin = await s.member('PUT', `/v1/accounts/${ACCOUNT}/pin`, { pin: PIN });
  check(r, pin.status === 200, `setting the PIN answered ${pin.status}`);
  // A profile without the required consent can't be put on a device.
  const unconsented = await s.member('POST', `/v1/accounts/${ACCOUNT}/devices/pairing-code`, {
    profileIds: [PROFILES.first.id],
  });
  r.measured.unconsentedRefused = unconsented.json?.code;
  check(r, unconsented.status === 403, 'a profile without consent is refused a code');

  const made = await s.member('POST', `/v1/accounts/${ACCOUNT}/devices/pairing-code`, {
    profileIds: [profileId],
  });
  const code: string = made.json?.code ?? '';
  r.measured.code = { digits: code.length, expiresAt: made.json?.expiresAt };
  check(r, /^\d{6}$/.test(code), 'the code is six digits');
  // The second browser: no cookie, only the code.
  const paired = await s.call('POST', '/v1/devices/pair', {}, { code, name: 'Hall tablet' });
  check(r, paired.status === 200, `pairing answered ${paired.status}`);
  const secret: string = paired.json?.secret ?? '';
  const again = await s.call('POST', '/v1/devices/pair', {}, { code, name: 'Another tablet' });
  check(r, again.status >= 400, 'a code works once');

  const asDevice = s.device(secret);
  const picker = await asDevice('GET', '/v1/device');
  const names = (picker.json?.profiles ?? []).map((p: { displayName: string }) => p.displayName);
  r.measured.picker = names;
  check(r, names.length === 1 && names[0] === 'Rio Example', 'the picker lists the profile alone');

  const asRio = s.device(secret, profileId);
  check(r, (await asRio('GET', '/v1/notes')).status === 200, 'the profile reads the notes');
  const memberRoute = await asRio('GET', `/v1/accounts/${ACCOUNT}/profiles`);
  r.measured.memberRouteAsProfile = memberRoute.status;
  check(r, memberRoute.status === 403, 'a member route refuses the profile');

  const wrong = await asDevice('POST', '/v1/device/gate', { pin: '1357' });
  r.measured.wrongPin = wrong.json?.code;
  check(r, wrong.status >= 400, 'a wrong PIN is refused');
  const right = await asDevice('POST', '/v1/device/gate', { pin: PIN });
  check(r, right.status === 200, `the right PIN opens the gate (${right.status})`);
  return { ...r, secret };
}
