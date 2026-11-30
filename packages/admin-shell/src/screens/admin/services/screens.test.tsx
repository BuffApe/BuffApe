// Admin › Services in the console, against the services routes: the list in each status (and a
// channel with nothing on in production), a service's page naming who changed it last, saving
// fields with a secret only ever replaced, a test showing its result, turning on and off after
// asking, a refusal, and a service that isn't there.
import type { ServiceRow } from '@buffcore/contracts/services';
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { owner } from '../../../test/helpers.tsx';
import { startConsole } from '../../../test/people.tsx';

const API = '/v1/admin/services';
const ME = owner.user.id;
const GONE = '01928c6e-0000-7000-8000-0000000000ff';
const AT = '2026-10-12T09:31:00.000Z';
const KEY = 're_made_up_key_for_tests';
const F = 'admin.services.fields';

const field = (
  key: string,
  label: string,
  secret: boolean,
  set: boolean,
  value: string | null,
) => ({
  key,
  label: `${F}.${label}`,
  secret,
  optional: false,
  generated: false,
  value,
  set,
});

const resend = (): ServiceRow => ({
  key: 'resend',
  channel: 'email',
  label: 'admin.services.names.resend',
  on: false,
  fields: [
    field('from', 'resend.from', false, true, 'hello@mail.example.test'),
    field('apiKey', 'resend.apiKey', true, true, null),
  ],
  lastTest: null,
  needs: null,
  changedAt: AT,
  changedBy: ME,
});

/** Sign in with Apple and Google, set up; Google needs Apple on first. */
const signIn = (key: 'apple' | 'google', on: boolean): ServiceRow => ({
  key,
  channel: 'sign-in',
  label: `admin.services.names.${key}`,
  on,
  fields: [field('clientId', `${key}.clientId`, false, true, 'made-up-id')],
  lastTest: null,
  needs: key === 'google' ? 'apple' : null,
  changedAt: AT,
  changedBy: ME,
});

const web = (): ServiceRow => ({
  key: 'web',
  channel: 'push',
  label: 'admin.services.names.web',
  on: false,
  fields: [
    { ...field('subject', 'web.subject', false, true, 'mailto:ops@example.test') },
    { ...field('publicKey', 'web.publicKey', false, false, null), generated: true },
    { ...field('privateKey', 'web.privateKey', true, false, null), generated: true },
  ],
  lastTest: { at: AT, ok: false, reason: '401 bad credentials' },
  needs: null,
  changedAt: AT,
  changedBy: GONE,
});

type NoneOn = 'kept' | 'files' | 'failed';

/** The services routes over what the server remembers; secrets are kept apart and never sent. */
function servicesApi(noneOn: NoneOn = 'files') {
  const rows: Record<string, ServiceRow> = { resend: resend(), web: web() };
  const secrets: Record<string, string> = {};
  const reply = (key: string) => ({ body: rows[key] });
  const set = (key: string, change: Partial<ServiceRow>) => {
    rows[key] = { ...(rows[key] as ServiceRow), ...change };
    return reply(key);
  };
  const handlers = {
    [`GET ${API}`]: () => ({ body: { items: Object.values(rows), noneOn } }),
    'GET /v1/admin/operators': () => ({
      body: {
        availableRoles: ['owner'],
        items: [{ userId: ME, name: owner.user.name, email: owner.user.email, roles: ['owner'] }],
      },
    }),
    [`PATCH ${API}/resend`]: (body: unknown) => {
      const { fields } = body as { fields: Record<string, string> };
      Object.assign(secrets, fields);
      return set('resend', { lastTest: null });
    },
    [`POST ${API}/resend/on`]: () => set('resend', { on: true }),
    [`POST ${API}/resend/off`]: () => set('resend', { on: false }),
    [`POST ${API}/resend/test`]: () =>
      set('resend', { lastTest: { at: AT, ok: false, reason: '403 The API key is invalid' } }),
    [`POST ${API}/web/on`]: () => ({
      status: 409,
      body: {
        code: 'service_incomplete',
        messageKey: 'ops.errors.serviceIncomplete',
        message: 'Fill in every field this service needs first.',
        details: { missing: ['subject'] },
      },
    }),
  };
  return { rows, secrets, handlers };
}

const sent = (api: { calls: { key: string; body: unknown }[] }, key: string) =>
  api.calls.filter((c) => c.key === key).map((c) => c.body ?? null);

const open = (api = servicesApi(), service = 'resend') =>
  startConsole(api.handlers, `/admin/services?service=${service}`);

describe('Admin › Services', () => {
  it('lists each channel’s services with their status; a row opens its page', async () => {
    startConsole(servicesApi().handlers, '/admin/services');
    const email = await screen.findByRole('table', { name: 'Email' });
    expect(within(email).getByText('Resend')).toBeTruthy();
    expect(within(email).getByText('Off')).toBeTruthy();
    const push = screen.getByRole('table', { name: 'Push' });
    expect(within(push).getByText('401 bad credentials')).toBeTruthy();
    // Development: nothing on goes to the outbox, not failing.
    expect(screen.getByText(/emails are written to the outbox/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Resend' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Resend' })).toBeTruthy();
    expect(window.location.search).toBe('?service=resend');
  });

  it('in production, a channel with nothing on says its messages fail', async () => {
    startConsole(servicesApi('failed').handlers, '/admin/services');
    expect(await screen.findByText(/Every email fails until a service is on/)).toBeTruthy();
  });

  it('says when the list can’t be read', async () => {
    startConsole(
      { [`GET ${API}`]: () => ({ status: 500, body: { code: 'internal' } }) },
      '/admin/services',
    );
    expect(await screen.findByRole('button', { name: /Try again/ })).toBeTruthy();
  });

  it('names who changed it last, or that they’re no longer here; never an ID', async () => {
    open();
    expect(await screen.findByText(owner.user.name)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All services' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Web push (browsers)' }));
    expect(await screen.findByText('Someone who is no longer an operator')).toBeTruthy();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it('saves a new secret, which then shows only as set; an emptied secret input sends nothing', async () => {
    const backend = servicesApi();
    const api = open(backend);
    fireEvent.click(await screen.findByRole('button', { name: 'Replace API key' }));
    const input = screen.getByLabelText('API key');
    fireEvent.change(input, { target: { value: KEY } });
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveProperty('disabled', true);
    fireEvent.change(input, { target: { value: KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/^Saved\./)).toBeTruthy();
    expect(sent(api, `PATCH ${API}/resend`)).toEqual([{ fields: { apiKey: KEY } }]);
    expect(backend.secrets.apiKey).toBe(KEY);
    // The input is gone and the value is nowhere on the page.
    expect(screen.queryByLabelText('API key')).toBeNull();
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(screen.getByRole('button', { name: 'Replace API key' })).toBeTruthy();
  });

  it('sends a test and shows its result with what the provider said', async () => {
    const backend = servicesApi();
    backend.rows.resend = { ...resend(), on: true };
    const api = open(backend);
    expect(await screen.findByText('On, not tested yet', { selector: 'strong' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Send a test' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(`Test failed ${formatDateTime('en', AT)}`)).toBeTruthy();
    expect(within(alert).getByText('403 The API key is invalid')).toBeTruthy();
    expect(sent(api, `POST ${API}/resend/test`)).toEqual([null]);
  });

  it('turning on asks first; cancelling sends nothing, confirming turns it on', async () => {
    const api = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    let dialog = screen.getByRole('dialog', { name: 'Turn on Resend?' });
    expect(within(dialog).getByText(/hasn’t passed a test yet/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent(api, `POST ${API}/resend/on`)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    dialog = screen.getByRole('dialog', { name: 'Turn on Resend?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('Resend is on.')).toBeTruthy();
    expect(sent(api, `POST ${API}/resend/on`)).toEqual([null]);
    expect(await screen.findByRole('button', { name: 'Turn off' })).toBeTruthy();
  });

  it('turning off the only email service in production asks first and says every email fails', async () => {
    const backend = servicesApi('failed');
    backend.rows.resend = { ...resend(), on: true };
    const api = open(backend);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
    const dialog = screen.getByRole('dialog', { name: 'Turn off Resend?' });
    expect(within(dialog).getByText(/every email fails until one is/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    expect(await screen.findByText('Resend is off.')).toBeTruthy();
    expect(sent(api, `POST ${API}/resend/off`)).toEqual([null]);
  });

  it('a field the service makes itself doesn’t block turning on; a refusal shows in the dialog', async () => {
    open(servicesApi(), 'web');
    const on = await screen.findByRole('button', { name: 'Turn on' });
    expect(on).toHaveProperty('disabled', false);
    fireEvent.click(on);
    const dialog = screen.getByRole('dialog', { name: 'Turn on Web push (browsers)?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    expect(await within(dialog).findByText(/Fill in every field/)).toBeTruthy();
  });

  it('keeps Google off until Apple is on, and lists both under sign-in', async () => {
    const backend = servicesApi();
    backend.rows.apple = signIn('apple', false);
    backend.rows.google = signIn('google', false);
    startConsole(backend.handlers, '/admin/services?service=google');
    expect(await screen.findByText(/Turn on Sign in with Apple first/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turn on' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'All services' }));
    const signIns = await screen.findByRole('table', { name: 'Sign-in' });
    expect(within(signIns).getByText('Sign in with Google')).toBeTruthy();
  });

  it('lets Google turn on once Apple is on', async () => {
    const backend = servicesApi();
    backend.rows.apple = signIn('apple', true);
    backend.rows.google = signIn('google', false);
    open(backend, 'google');
    expect(await screen.findByRole('button', { name: 'Turn on' })).toHaveProperty(
      'disabled',
      false,
    );
    expect(screen.queryByText(/Turn on Sign in with Apple first/)).toBeNull();
  });

  it('keeps a second email service off while one is on, naming it; push has no such limit', async () => {
    const backend = servicesApi();
    backend.rows.resend = { ...resend(), on: true };
    backend.rows.smtp = {
      ...resend(),
      key: 'smtp',
      label: 'admin.services.names.smtp',
      note: 'admin.services.notes.smtp',
      fields: [field('host', 'smtp.host', false, true, 'mail.example.test')],
    };
    startConsole(backend.handlers, '/admin/services?service=smtp');
    expect(await screen.findByText(/Turn off Resend first/)).toBeTruthy();
    expect(screen.getByText(/SMTP reports no deliveries or bounces/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turn on' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'All services' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Web push (browsers)' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Web push (browsers)' }),
    ).toBeTruthy();
    expect(screen.queryByText(/first: this channel/)).toBeNull();
  });

  it('says so when the address names a service that isn’t there', async () => {
    open(servicesApi(), 'nowhere');
    expect(
      await screen.findByText('No service by that name is used by the features that are on.'),
    ).toBeTruthy();
  });
});
