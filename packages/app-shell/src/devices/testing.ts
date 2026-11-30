/**
 * For the shell's tests: a fake API that behaves like the devices and identity routes (S2, S3),
 * with made-up people. The member's session is a cookie (a call with `credentials: 'include'`)
 * or a bearer token; a device's grant is the `x-ape-device` header, which wins over both, as on
 * the server. Every call is recorded with its headers and credentials.
 */

export const TOKEN = 'member-session-token';
export const ACCOUNT = '01928c6e-0000-7000-8000-00000000ac01';
/** The member who sets devices up. */
export const MEMBER = '01928c6e-0000-7000-8000-00000000ac02';
export const MILA = {
  id: '01928c6e-0000-7000-8000-0000000000b1',
  displayName: 'Mila',
  locale: 'es',
};
export const TOMAS = {
  id: '01928c6e-0000-7000-8000-0000000000b2',
  displayName: 'Tomás',
  locale: 'en',
};

export const ME = {
  user: {
    id: '01928c6e-0000-7000-8000-000000000002',
    name: 'Mia Member',
    email: 'member@example.test',
    emailVerified: true,
    locale: 'en',
    twoFactorEnabled: false,
  },
  operator: null,
  accounts: [{ id: ACCOUNT, displayId: 'A-1', role: 'owner', isPrimary: true }],
};

export interface Call {
  key: string;
  headers: Record<string, string>;
  credentials: RequestCredentials | undefined;
  body: unknown;
}

interface FakeDevice {
  id: string;
  profileIds: string[];
}

type Answer = { status?: number; body: unknown };
const refuse = (status: number, code: string, details?: Record<string, unknown>): Answer => ({
  status,
  body: { code, messageKey: `test.${code}`, ...(details ? { details } : {}) },
});

export function fakeServer() {
  const state = {
    /** The member's session is live (signed in, not signed out). */
    session: false,
    /** Sign-out answers but the session stays (a server that refuses it). */
    stubborn: false,
    /** The last sign-in is older than the server's fresh sign-in minutes. */
    staleSignIn: false,
    pin: null as string | null,
    wrong: 0,
    locked: false,
    code: '482917',
    profiles: [MILA, TOMAS],
    devices: new Map<string, FakeDevice>(),
    /** Profiles that lack a consent the product requires. */
    consentMissing: new Set<string>(),
    /** Profiles the Owner paused (v0.6). */
    paused: new Set<string>(),
    /** The server can't be reached: every call fails as a network error does. */
    down: false,
  };
  const calls: Call[] = [];
  let made = 0;

  const grant = (profileIds: string[], name: string) => {
    made += 1;
    const secret = `grant-secret-${made}`;
    const device = {
      id: `01928c6e-0000-7000-8000-0000000d0${String(made).padStart(3, '0')}`,
      profileIds,
    };
    state.devices.set(secret, device);
    const at = new Date().toISOString();
    return {
      secret,
      device: {
        ...device,
        accountId: ACCOUNT,
        name,
        createdBy: MEMBER,
        createdAt: at,
        lastSeenAt: null,
      },
    };
  };

  const checkPin = (pin: string): Answer | null => {
    if (state.locked) return refuse(429, 'gate_locked', { seconds: 30 });
    if (pin === state.pin) {
      state.wrong = 0;
      return null;
    }
    state.wrong += 1;
    if (state.wrong >= 3) {
      state.locked = true;
      return refuse(429, 'gate_locked', { seconds: 30 });
    }
    return refuse(403, 'pin_wrong', { triesLeft: 3 - state.wrong });
  };

  /** A device's calls: only its own routes, as the device or a profile its grant names. */
  const asDevice = (
    key: string,
    device: FakeDevice,
    secret: string,
    profile: string | undefined,
    body: unknown,
  ): Answer => {
    if (profile !== undefined && !device.profileIds.includes(profile))
      return refuse(403, 'profile_not_on_device');
    if (profile !== undefined && state.paused.has(profile)) return refuse(403, 'profile_paused');
    if (profile !== undefined && state.consentMissing.has(profile))
      return refuse(403, 'consent_required');
    if (key === 'GET /v1/device') {
      const profiles = state.profiles.filter((p) => device.profileIds.includes(p.id));
      return { body: { device: { id: device.id, accountId: ACCOUNT, name: 'Tablet' }, profiles } };
    }
    if (key === 'POST /v1/device/gate' || key === 'POST /v1/device/leave') {
      const refused = checkPin((body as { pin: string }).pin);
      if (refused) return refused;
      if (key.endsWith('leave')) state.devices.delete(secret);
      return { body: { ok: true } };
    }
    if (key === 'GET /v1/notes' && profile) return { body: { items: [`${profile}'s note`] } };
    if (key === 'POST /v1/events' || key === 'POST /v1/errors') return { body: { ok: true } };
    return refuse(403, 'forbidden');
  };

  const asMember = (key: string, body: unknown): Answer => {
    if (key === 'GET /v1/me') return { body: ME };
    if (key === 'POST /v1/auth/sign-out') {
      if (!state.stubborn) state.session = false;
      return { body: { success: true } };
    }
    if (key === 'GET /v1/notes') return { body: { items: ["the member's note"] } };
    if (key === `GET /v1/accounts/${ACCOUNT}/profiles`)
      return { body: { items: state.profiles.map(row), nextCursor: null } };
    if (key === `GET /v1/accounts/${ACCOUNT}/pin`) return { body: { set: state.pin !== null } };
    if (key === `PUT /v1/accounts/${ACCOUNT}/pin`) {
      if (state.staleSignIn) return refuse(403, 'sign_in_again');
      state.pin = (body as { pin: string }).pin;
      return { body: { ok: true } };
    }
    if (key === `POST /v1/accounts/${ACCOUNT}/devices`) {
      if (state.pin === null) return refuse(409, 'pin_required');
      const { profileIds, name } = body as { profileIds: string[]; name: string };
      return { body: grant(profileIds, name) };
    }
    if (key === `POST /v1/accounts/${ACCOUNT}/devices/pairing-code`) {
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
      return { body: { code: state.code, expiresAt } };
    }
    if (key.startsWith('DELETE /v1/devices/')) {
      for (const [secret, d] of state.devices) if (key.endsWith(d.id)) state.devices.delete(secret);
      return { body: { ok: true } };
    }
    if (key === 'POST /v1/events' || key === 'POST /v1/errors') return { body: { ok: true } };
    return refuse(404, 'not_found');
  };

  const answer = (key: string, call: Call): Answer => {
    const secret = call.headers['x-ape-device'];
    if (secret !== undefined) {
      const device = state.devices.get(secret);
      if (!device) return refuse(401, 'device_unknown');
      return asDevice(key, device, secret, call.headers['x-ape-profile'], call.body);
    }
    if (key === 'POST /v1/auth/sign-in/email') {
      state.session = true;
      state.staleSignIn = false;
      return { body: { token: TOKEN } };
    }
    if (key === 'POST /v1/devices/pair') {
      const { code, name } = call.body as { code: string; name: string };
      if (code !== state.code) return refuse(400, 'pairing_code_invalid');
      state.code = 'used';
      return { body: grant([MILA.id, TOMAS.id], name) };
    }
    const member =
      state.session &&
      (call.headers.authorization === `Bearer ${TOKEN}` || call.credentials === 'include');
    if (!member) return refuse(401, 'unauthenticated');
    return asMember(key, call.body);
  };

  const fetch = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${new URL(url).pathname}`;
    const call: Call = {
      key,
      headers: { ...(init.headers as Record<string, string>) },
      credentials: init.credentials,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    if (state.down) throw new TypeError('Failed to fetch');
    const { status = 200, body } = answer(key, call);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof globalThis.fetch;

  return { fetch, calls, state };
}

const row = (p: { id: string; displayName: string; locale: string }) => ({
  ...p,
  displayId: `P-${p.displayName}`,
  accountId: ACCOUNT,
  settings: {},
  isTest: false,
  createdAt: '2026-10-01T10:00:00.000Z',
});

/** The calls a device in profile mode made: every one must carry its grant and nothing else. */
export const deviceCalls = (calls: readonly Call[]) =>
  calls.filter((c) => c.headers['x-ape-device'] !== undefined);
