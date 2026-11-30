import {
  type ApiError,
  fillPath,
  type RouteDef,
  type RouteInput,
  type RouteOutput,
} from '@buffcore/contracts';
import { ApiCallError } from './api-error.ts';
import { clientDestination } from './client-destination.ts';

export { ApiCallError } from './api-error.ts';

export interface ClientOptions {
  /** The API's base URL, e.g. http://localhost:4300. */
  baseUrl: string;
  /** Native apps: the session token from secure storage, sent as a bearer token. The web uses cookies. */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /** The account this member client acts for. Omit to use the server's default. */
  accountId?: string;
  /** The reader's language, sent as Accept-Language. */
  getLocale?: () => string;
  /** The admin screen a call comes from, for the audit log. */
  getScreen?: () => string | undefined;
  /** Extra headers on every call, e.g. the embedded preview's `x-ape-preview` token. */
  headers?: Readonly<Record<string, string>>;
  /**
   * A device in profile mode (v0.5): its grant and the profile picked, or nothing in member mode.
   * While it answers a grant, every call carries `x-ape-device` (and `x-ape-profile` once a
   * profile is picked) and never the member's session: no bearer token, and no cookie.
   */
  getDevice?: () => DeviceHeaders | null | undefined | Promise<DeviceHeaders | null | undefined>;
  /**
   * A call made with a grant was refused for the device's sake: `device_unknown` (the device was
   * removed), `profile_not_on_device` and `consent_required` (the profile can't use it now), or
   * `profile_paused` (v0.6: the Owner paused the profile). Given the grant the call carried, so an
   * older grant's answer can be told apart.
   */
  onDeviceRefused?: (code: DeviceRefusal, sent: DeviceHeaders) => void;
  /** The product's own services beside the API (v0.7.2): `fetch` signs calls to them, as to the API. */
  services?: readonly string[];
  fetch?: typeof fetch;
}

/** What a device in profile mode sends: its grant's secret, and the profile it acts as. */
export interface DeviceHeaders {
  secret: string;
  profileId?: string | undefined;
}

const DEVICE_REFUSALS = [
  'device_unknown',
  'profile_not_on_device',
  'consent_required',
  'profile_paused',
] as const;
export type DeviceRefusal = (typeof DEVICE_REFUSALS)[number];
const isRefusal = (code: string): code is DeviceRefusal =>
  (DEVICE_REFUSALS as readonly string[]).includes(code);

const random = () => {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
};

/** A UUIDv7 made on the client, so retries never create duplicates. */
export function uuidv7(now = Date.now()): string {
  const b = random();
  for (let i = 0; i < 6; i++) b[i] = Math.floor(now / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = 0x70 | ((b[6] as number) & 0x0f);
  b[8] = 0x80 | ((b[8] as number) & 0x3f);
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function queryString(query: Record<string, unknown> | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== null) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : '';
}

export type Client = ReturnType<typeof clientFor> & {
  /** A client with the same credentials and a fixed acting account. */
  withAccount(accountId: string): Client;
};

/** The typed API client: `await api.call(getMe, {})`. Writes get an idempotency key automatically. */
export function createClient(options: ClientOptions): Client {
  return {
    ...clientFor(options),
    withAccount: (accountId) => createClient({ ...options, accountId }),
  };
}

function clientFor(options: ClientOptions) {
  const { headers, resolve, send } = clientDestination(options);
  const locale = () => options.getLocale?.();
  const { accountId } = options;

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
    publicRoute = false,
  ): Promise<T> {
    const url = resolve(path);
    const device = (await options.getDevice?.()) ?? null;
    const res = await send(
      url,
      {
        method,
        // In profile mode the member's cookie stays home: the grant alone says who is calling.
        credentials: device ? 'omit' : 'include',
        headers: { ...(await headers(body !== undefined, device)), ...extra },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      },
      publicRoute || device !== null,
    );
    const text = await res.text();
    const data = text ? (JSON.parse(text) as unknown) : null;
    if (!res.ok) {
      const error = new ApiCallError(res.status, (data ?? {}) as Partial<ApiError>);
      if (device && isRefusal(error.code)) options.onDeviceRefused?.(error.code, device);
      throw error;
    }
    return data as T;
  }

  return {
    /** The API's base URL (a live session's socket opens on the same host). */
    baseUrl: options.baseUrl,

    /** The reader's language the client sends now (`getLocale`), if any. */
    locale,

    /** The acting account used for calls and query keys. */
    accountId,

    async call<R extends RouteDef>(
      route: R,
      input: RouteInput<R>,
      opts: { idempotencyKey?: string } = {},
    ): Promise<RouteOutput<R>> {
      const path =
        fillPath(route.path, input.params as Record<string, unknown>) +
        queryString(input.query as Record<string, unknown>);
      const extra: Record<string, string> =
        route.method === 'GET' ? {} : { 'idempotency-key': opts.idempotencyKey ?? uuidv7() };
      return request<RouteOutput<R>>(
        route.method,
        path,
        input.body,
        extra,
        route.access === 'public',
      );
    },

    /** Sign-in, two-step sign-in and email codes (the sign-in library's endpoints). */
    auth: {
      signIn: (email: string, password: string) =>
        request<{ twoFactorRedirect?: boolean; token?: string }>('POST', '/v1/auth/sign-in/email', {
          email,
          password,
        }),
      verifyTotp: (code: string, trustDevice = false) =>
        request<{ token?: string }>('POST', '/v1/auth/two-factor/verify-totp', {
          code,
          trustDevice,
        }),
      verifyBackupCode: (code: string) =>
        request<{ token?: string }>('POST', '/v1/auth/two-factor/verify-backup-code', { code }),
      enableTwoFactor: (password: string) =>
        request<{ totpURI: string; backupCodes: string[] }>('POST', '/v1/auth/two-factor/enable', {
          password,
        }),
      verifyEmail: (email: string, otp: string) =>
        request<unknown>('POST', '/v1/auth/email-otp/verify-email', { email, otp }),
      sendEmailCode: (email: string) =>
        request<unknown>('POST', '/v1/auth/email-otp/send-verification-otp', {
          email,
          type: 'email-verification',
        }),
      /** Email a sign-in code (products that offer `email-code`). Says nothing about unknown emails. */
      sendSignInCode: (email: string) =>
        request<unknown>('POST', '/v1/auth/email-otp/send-verification-otp', {
          email,
          type: 'sign-in',
        }),
      signInWithCode: (email: string, otp: string) =>
        request<{ token?: string }>('POST', '/v1/auth/sign-in/email-otp', { email, otp }),
      /** Email a reset code. Same answer for any address; 429 TOO_MANY_CODES after 3 an hour. */
      requestPasswordReset: (email: string) =>
        request<unknown>('POST', '/v1/auth/email-otp/request-password-reset', { email }),
      /** Set a new password with the emailed code. Signs nobody in and ends every session. */
      resetPassword: (email: string, otp: string, password: string) =>
        request<unknown>('POST', '/v1/auth/email-otp/reset-password', { email, otp, password }),
      signOut: () => request<unknown>('POST', '/v1/auth/sign-out', {}),
      /** The consent page (`mcp-server`): a registered MCP client's name, for anyone signed in. */
      oauthClient: (clientId: string) =>
        request<{ client_id: string; client_name?: string }>(
          'GET',
          `/v1/auth/oauth2/public-client${queryString({ client_id: clientId })}`,
        ),
      /**
       * The consent page's answer, with the signed request it was opened with (its query): where
       * to send the person next. 403 `NOT_AN_OPERATOR` unless an operator freshly signed in; a
       * members' client's `accountId` is the account it acts in (403 `NOT_A_MEMBER` if not theirs).
       */
      oauthConsent: (accept: boolean, oauthQuery: string, accountId?: string) =>
        request<{ url: string }>('POST', '/v1/auth/oauth2/consent', {
          accept,
          oauth_query: oauthQuery,
          ...(accountId ? { account_id: accountId } : {}),
        }),
    },

    /**
     * A file the API sends instead of JSON (e.g. a ready export's ZIP at a path with its params
     * filled), signed in as every call is. A refusal throws the one error shape.
     */
    async download(path: string): Promise<Blob> {
      const url = resolve(path);
      const device = (await options.getDevice?.()) ?? null;
      const res = await send(
        url,
        {
          method: 'GET',
          credentials: device ? 'omit' : 'include',
          headers: await headers(false, device),
        },
        device !== null,
      );
      if (res.ok) return res.blob();
      const text = await res.text();
      let body: Partial<ApiError> = {};
      try {
        body = text ? (JSON.parse(text) as Partial<ApiError>) : {};
      } catch {
        // Not the one error shape (e.g. a proxy's page): the status says enough.
      }
      throw new ApiCallError(res.status, body);
    },

    /** A plain `fetch` to the API or one of `services`, signed in as `call` is; elsewhere it throws. */
    async fetch(url: string, init: RequestInit = {}): Promise<Response> {
      const target = resolve(url);
      const device = (await options.getDevice?.()) ?? null;
      const merged = new Headers(init.headers);
      for (const [name, value] of Object.entries(await headers(false, device)))
        merged.set(name, value);
      return send(
        target,
        {
          ...init,
          credentials: device ? 'omit' : 'include',
          headers: Object.fromEntries(merged),
        },
        device !== null,
      );
    },

    /** Report an uncaught error. Never throws. */
    async reportError(
      source: 'admin' | 'web' | 'ios' | 'android',
      error: unknown,
      where?: string,
      release?: string,
    ) {
      const e = error instanceof Error ? error : new Error(String(error));
      await request('POST', '/v1/errors', {
        source,
        type: e.name.slice(0, 100),
        message: e.message.slice(0, 1000),
        ...(e.stack ? { stack: e.stack.slice(0, 16_000) } : {}),
        ...(where ? { where: where.slice(0, 200) } : {}),
        ...(release ? { release } : {}),
      }).catch(() => undefined);
    },

    request,
  };
}
