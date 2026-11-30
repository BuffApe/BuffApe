// The Admin › Services views (version D): the list by channel in each status, a channel with
// nothing on, a service's settings (a secret only ever "set"), its status from the last test, and
// turning on or off asking first. English, Spanish and en-XA.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../../test/helpers.tsx';
import type { ServiceViewProps } from './ServiceView.tsx';
import { ServiceAsking, ServicesView, ServiceView } from './scenes.tsx';
import type { ServiceFieldRow, ServiceRow } from './types.ts';

const ANA = '01928c6e-0000-7000-8000-00000000000a';
const GONE = '01928c6e-0000-7000-8000-0000000000ff';
const PASSED = '2026-10-11T16:42:00.000Z';
const FAILED = '2026-10-12T09:31:00.000Z';
const REASON = '403 InvalidProviderToken';
const noop = () => undefined;

const F = 'admin.services.fields';
const field = (key: string, label: string, secret: boolean, set: boolean, value: string | null) =>
  ({ key, label: `${F}.${label}`, secret, optional: false, value, set }) satisfies ServiceFieldRow;

const resend: ServiceRow = {
  key: 'resend',
  channel: 'email',
  label: 'admin.services.names.resend',
  on: true,
  fields: [
    field('from', 'resend.from', false, true, 'hello@mail.example.test'),
    field('apiKey', 'resend.apiKey', true, true, null),
    { ...field('webhookSecret', 'resend.webhookSecret', true, false, null), optional: true },
  ],
  lastTest: { at: PASSED, ok: true, reason: null },
  changedAt: PASSED,
  changedBy: ANA,
};
const fcm: ServiceRow = {
  key: 'fcm',
  channel: 'push',
  label: 'admin.services.names.fcm',
  on: true,
  fields: [field('serviceAccount', 'fcm.serviceAccount', true, true, null)],
  lastTest: null,
  changedAt: null,
  changedBy: null,
};
const apns: ServiceRow = {
  key: 'apns',
  channel: 'push',
  label: 'admin.services.names.apns',
  on: true,
  fields: [field('keyId', 'apns.keyId', false, true, 'AB12CD34EF')],
  lastTest: { at: FAILED, ok: false, reason: REASON },
  changedAt: FAILED,
  changedBy: GONE,
};
const web: ServiceRow = {
  key: 'web',
  channel: 'push',
  label: 'admin.services.names.web',
  on: false,
  fields: [field('privateKey', 'web.privateKey', true, false, null)],
  lastTest: null,
  changedAt: null,
  changedBy: null,
};
/** SMTP off, set up, with its security a choice and its note. */
const smtp: ServiceRow = {
  key: 'smtp',
  channel: 'email',
  label: 'admin.services.names.smtp',
  note: 'admin.services.notes.smtp',
  on: false,
  fields: [
    field('host', 'smtp.host', false, true, 'mail.example.test'),
    {
      ...field('security', 'smtp.security', false, true, 'starttls'),
      choices: ['tls', 'starttls', 'none'],
    },
  ],
  lastTest: null,
  changedAt: null,
  changedBy: null,
};
const NOTE = 'SMTP reports no deliveries or bounces: its emails stay sent.';
const all = [resend, fcm, apns, web];
const names = { [ANA]: 'Ana Rivera' };
/** What the scenes show as written, in every language. */
const data = [
  'Resend',
  'Ana Rivera',
  REASON,
  '/dev/emails',
  '/dev/push',
  ...[PASSED, FAILED].map((d) => formatDateTime('en-XA', d)),
];

/** Inbound mail, off, set up to receive from a provider's post. */
const inbound: ServiceRow = {
  key: 'inbound',
  channel: 'inbound',
  label: 'admin.services.names.inbound',
  note: 'admin.services.notes.inbound',
  on: false,
  fields: [
    { ...field('source', 'inbound.source', false, true, 'post'), choices: ['ses', 'post'] },
    { ...field('sharedSecret', 'inbound.sharedSecret', true, true, null), optional: true },
  ],
  lastTest: null,
  changedAt: null,
  changedBy: null,
};

const rowOf = (name: string, table: string) =>
  within(screen.getByRole('table', { name: table }))
    .getByText(name)
    .closest('[role=row]') as HTMLElement;

describe('ServicesView', () => {
  it('lists each channel’s services with their status from the last test', () => {
    renderIn(<ServicesView services={all} production={false} onOpen={noop} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Services' })).toBeTruthy();
    const passed = rowOf('Resend', 'Email');
    expect(within(passed).getByText('On, test passed')).toBeTruthy();
    expect(within(passed).getByText(`Passed ${formatDateTime('en', PASSED)}`)).toBeTruthy();
    // Untested is never shown as passing.
    const untested = rowOf('Firebase Cloud Messaging (Android)', 'Push');
    expect(within(untested).getByText('On, not tested yet')).toBeTruthy();
    expect(within(untested).getByText('Never tested')).toBeTruthy();
    const failed = rowOf('Apple Push Notification service (iPhone and iPad)', 'Push');
    expect(within(failed).getByText('On, test failed')).toBeTruthy();
    expect(within(failed).getByText(REASON)).toBeTruthy();
    expect(within(rowOf('Web push (browsers)', 'Push')).getByText('Off')).toBeTruthy();
    // A channel with a service on says nothing about failing.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens a service, or sets it up while a required field is missing', () => {
    const onOpen = vi.fn();
    renderIn(<ServicesView services={all} production={false} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Resend' }));
    expect(onOpen).toHaveBeenCalledWith(resend);
    fireEvent.click(screen.getByRole('button', { name: 'Set up Web push (browsers)' }));
    expect(onOpen).toHaveBeenCalledWith(web);
  });

  it('in production, a channel with nothing on says its messages fail', () => {
    const off = all.map((s) => (s.channel === 'push' ? { ...s, on: false } : s));
    renderIn(<ServicesView services={off} production onOpen={noop} />);
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('No push service is on')).toBeTruthy();
    expect(within(alert).getByText(/Every push message fails/)).toBeTruthy();
    expect(screen.queryByText('No email service is on')).toBeNull();
  });

  it('in development, a channel with nothing on goes to the outbox; an unused channel is left out', () => {
    renderIn(
      <ServicesView services={[{ ...resend, on: false }]} production={false} onOpen={noop} />,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText(/emails are written to the outbox/)).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Push' })).toBeNull();
  });

  it('a channel for inbound mail with nothing on is only information, not a failure', () => {
    renderIn(<ServicesView services={[inbound]} production onOpen={noop} />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('No mail is received')).toBeTruthy();
    expect(within(rowOf('Inbound mail', 'Inbound mail')).getByText('Off')).toBeTruthy();
  });

  it('shows a service’s note under its name', () => {
    renderIn(<ServicesView services={[resend, smtp]} production={false} onOpen={noop} />);
    expect(within(rowOf('SMTP', 'Email')).getByText(NOTE)).toBeTruthy();
    expect(within(rowOf('Resend', 'Email')).queryByText(NOTE)).toBeNull();
  });

  it('shows a state instead of the lists; reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(
      <ServicesView services={all} production onOpen={noop} state={<p>loading</p>} />,
    );
    expect(screen.queryByRole('table')).toBeNull();
    unmount();
    const es = renderIn(<ServicesView services={all} production onOpen={noop} />, 'es');
    expect(screen.getByRole('heading', { level: 1, name: 'Servicios' })).toBeTruthy();
    expect(within(rowOf('Resend', 'Correo')).getByText('Activo, prueba superada')).toBeTruthy();
    es.unmount();
    const off = all.map((s) => ({ ...s, on: false }));
    const { container } = renderIn(
      <ServicesView services={off} production onOpen={noop} />,
      'en-XA',
    );
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

const page = (props: Partial<ServiceViewProps> = {}): ServiceViewProps => ({
  service: resend,
  names,
  edits: {},
  replacing: [],
  onField: noop,
  onReplace: noop,
  onKeep: noop,
  onSave: noop,
  onTest: noop,
  onOn: noop,
  onOff: noop,
  onBack: noop,
  ...props,
});

describe('ServiceView', () => {
  it('shows a plain field’s value, and a secret only as set or not', () => {
    const { container } = renderIn(<ServiceView {...page()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Resend' })).toBeTruthy();
    expect(screen.getByLabelText('From address')).toHaveProperty(
      'value',
      'hello@mail.example.test',
    );
    // A secret has no input until it is replaced, so its value can't be shown.
    expect(screen.queryByLabelText('API key')).toBeNull();
    expect(container.querySelectorAll('input')).toHaveLength(1);
    const key = screen.getByText('API key').closest('div') as HTMLElement;
    expect(within(key).getByText('Set')).toBeTruthy();
    const webhook = screen.getByText('Webhook signing secret').closest('div') as HTMLElement;
    expect(within(webhook).getByText('Not set')).toBeTruthy();
    expect(screen.getByText(`Test passed ${formatDateTime('en', PASSED)}`)).toBeTruthy();
    expect(screen.getByText('Ana Rivera')).toBeTruthy();
  });

  it('replaces a secret with an empty input, and keeps the stored one when asked', () => {
    const onReplace = vi.fn();
    const onKeep = vi.fn();
    const onField = vi.fn();
    const { unmount } = renderIn(<ServiceView {...page({ onReplace })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Replace API key' }));
    expect(onReplace).toHaveBeenCalledWith('apiKey');
    fireEvent.click(screen.getByRole('button', { name: 'Set Webhook signing secret' }));
    expect(onReplace).toHaveBeenCalledWith('webhookSecret');
    unmount();
    renderIn(<ServiceView {...page({ replacing: ['apiKey'], onKeep, onField })} />);
    const input = screen.getByLabelText('API key');
    expect(input).toHaveProperty('value', '');
    expect(input).toHaveProperty('type', 'password');
    fireEvent.change(input, { target: { value: 're_new' } });
    expect(onField).toHaveBeenCalledWith('apiKey', 're_new');
    fireEvent.click(screen.getByRole('button', { name: 'Keep the one set' }));
    expect(onKeep).toHaveBeenCalledWith('apiKey');
  });

  it('saves only with changes; a change waits for saving before a test or turning on', () => {
    const onSave = vi.fn();
    const { unmount } = renderIn(<ServiceView {...page({ onSave })} />);
    expect(screen.getByRole('button', { name: 'Save changes' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Send a test' })).toHaveProperty('disabled', false);
    unmount();
    renderIn(<ServiceView {...page({ onSave, edits: { from: 'x@example.test' } })} />);
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send a test' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onSave).toHaveBeenCalled();
  });

  it('turns off when on, and on when off; a missing field keeps it from turning on', () => {
    const onOff = vi.fn();
    const onOn = vi.fn();
    const onTest = vi.fn();
    const { unmount } = renderIn(<ServiceView {...page({ onOff, onTest })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(onOff).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }));
    expect(onTest).toHaveBeenCalled();
    unmount();
    const off = renderIn(<ServiceView {...page({ service: { ...fcm, on: false }, onOn })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(onOn).toHaveBeenCalled();
    off.unmount();
    renderIn(<ServiceView {...page({ service: web })} />);
    expect(screen.getByRole('button', { name: 'Turn on' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Set Private key to turn it on.')).toBeTruthy();
  });

  it('a field the service makes itself never keeps it from turning on, and says so', () => {
    const made = { ...web, fields: web.fields.map((f) => ({ ...f, generated: true })) };
    renderIn(<ServiceView {...page({ service: made })} />);
    expect(screen.getByRole('button', { name: 'Turn on' })).toHaveProperty('disabled', false);
    expect(screen.getByRole('button', { name: 'Send a test' })).toHaveProperty('disabled', false);
    expect(
      screen.getByText('Made by the service when it’s first turned on or tested.'),
    ).toBeTruthy();
  });

  it('offers a field with choices as a select of their labels; nothing chosen says so', () => {
    const onField = vi.fn();
    const { unmount } = renderIn(<ServiceView {...page({ service: smtp, onField })} />);
    const security = screen.getByLabelText('Security') as HTMLSelectElement;
    expect(security.tagName).toBe('SELECT');
    expect(security.value).toBe('starttls');
    expect([...security.options].map((o) => o.text)).toEqual([
      'TLS from the start (usually port 465)',
      'STARTTLS, required (usually port 587)',
      'None: sent in the clear (never in production)',
    ]);
    fireEvent.change(security, { target: { value: 'tls' } });
    expect(onField).toHaveBeenCalledWith('security', 'tls');
    unmount();
    const unset = smtp.fields.map((f) => (f.choices ? { ...f, value: null, set: false } : f));
    renderIn(<ServiceView {...page({ service: { ...smtp, fields: unset } })} />);
    const empty = screen.getByLabelText('Security') as HTMLSelectElement;
    expect(empty.value).toBe('');
    expect(empty.options[0]?.text).toBe('Choose…');
    expect(screen.getByText('Set Security to turn it on.')).toBeTruthy();
  });

  it('shows its note under its name', () => {
    renderIn(<ServiceView {...page({ service: smtp })} />);
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.getByText('Email · sends the product’s emails while it’s on.')).toBeTruthy();
  });

  it('while another email service is on, says to turn that one off first', () => {
    const onOn = vi.fn();
    const taken = { takenBy: 'admin.services.names.resend', onOn };
    const { unmount } = renderIn(<ServiceView {...page({ service: smtp, ...taken })} />);
    const turnOn = screen.getByRole('button', { name: 'Turn on' });
    expect(turnOn).toHaveProperty('disabled', true);
    fireEvent.click(turnOn);
    expect(onOn).not.toHaveBeenCalled();
    expect(
      screen.getByText('Turn off Resend first: this channel sends through one service at a time.'),
    ).toBeTruthy();
    // A test still runs: credentials can be checked before switching.
    expect(screen.getByRole('button', { name: 'Send a test' })).toHaveProperty('disabled', false);
    unmount();
    renderIn(<ServiceView {...page({ service: smtp, ...taken })} />, 'es');
    expect(
      screen.getByText('Desactiva primero Resend: este canal envía con un solo servicio a la vez.'),
    ).toBeTruthy();
  });

  it('says the status honestly: untested, failed with the reason, off, and testing', () => {
    const { unmount } = renderIn(<ServiceView {...page({ service: fcm })} />);
    expect(screen.getByText('On, not tested yet', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText(/isn’t known to work/)).toBeTruthy();
    unmount();
    const failed = renderIn(<ServiceView {...page({ service: apns })} />);
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(`Test failed ${formatDateTime('en', FAILED)}`)).toBeTruthy();
    expect(within(alert).getByText(REASON)).toBeTruthy();
    // Last change names a person, never an ID: someone with no name here is no longer an operator.
    expect(screen.getByText('Someone who is no longer an operator')).toBeTruthy();
    expect(screen.queryByText(GONE)).toBeNull();
    failed.unmount();
    const off = renderIn(<ServiceView {...page({ service: { ...apns, on: false } })} />);
    expect(
      screen.getByText(
        'Off: nothing is sent through Apple Push Notification service (iPhone and iPad).',
      ),
    ).toBeTruthy();
    expect(screen.getByText(`Its last test failed ${formatDateTime('en', FAILED)}.`)).toBeTruthy();
    off.unmount();
    renderIn(<ServiceView {...page({ testing: true })} />);
    expect(screen.getByText('Sending a test…')).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(<ServiceView {...page({ service: apns })} />, 'es');
    expect(screen.getByRole('button', { name: 'Apagar' })).toBeTruthy();
    expect(
      screen.getByText('Lo que dijo Apple Push Notification service (iPhone y iPad):'),
    ).toBeTruthy();
    unmount();
    const { container } = renderIn(
      <ServiceView {...page({ replacing: ['apiKey'], edits: { apiKey: 'x' } })} />,
      'en-XA',
    );
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

describe('asking before turning on or off', () => {
  const asking = (service: ServiceRow, alone: boolean, production: boolean, locale = 'en') =>
    renderIn(
      <ServiceAsking {...page({ service })} alone={alone} production={production} />,
      locale,
    );

  it('turning on says what goes through it, that it isn’t tested yet, and the undo', () => {
    asking({ ...fcm, on: false }, false, false);
    const dialog = screen.getByRole('dialog', {
      name: 'Turn on Firebase Cloud Messaging (Android)?',
    });
    expect(within(dialog).getByText(/Push messages for its devices go through/)).toBeTruthy();
    expect(within(dialog).getByText(/hasn’t passed a test yet/)).toBeTruthy();
    expect(within(dialog).getByText('Turn it off at any time.', { exact: false })).toBeTruthy();
  });

  it('turning on inbound mail says mail is accepted and handed on, in both languages', () => {
    const { unmount } = asking(inbound, true, true);
    expect(
      within(screen.getByRole('dialog', { name: 'Turn on Inbound mail?' })).getByText(
        /Mail that arrives at this server is accepted/,
      ),
    ).toBeTruthy();
    unmount();
    asking(inbound, true, true, 'es');
    expect(screen.getByRole('dialog', { name: '¿Activar Correo entrante?' })).toBeTruthy();
  });

  it('turning on a service whose test passed doesn’t warn', () => {
    asking({ ...resend, on: false }, false, false);
    expect(screen.getByText('Every email goes through Resend, from the next one.')).toBeTruthy();
    expect(screen.queryByText(/hasn’t passed a test yet/)).toBeNull();
  });

  it('turning off the only email service in production says every email fails', () => {
    asking(resend, true, true);
    const dialog = screen.getByRole('dialog', { name: 'Turn off Resend?' });
    expect(within(dialog).getByText(/every email fails until one is/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Turn off' })).toBeTruthy();
  });

  it('turning off says where messages go in development, and nothing when another is on', () => {
    const { unmount } = asking(fcm, true, false);
    expect(screen.getByText(/in development, push messages go to fake push/)).toBeTruthy();
    unmount();
    asking(fcm, false, true);
    expect(screen.queryByText(/No other push service is on/)).toBeNull();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = asking(resend, true, true, 'es');
    expect(screen.getByRole('dialog', { name: '¿Apagar Resend?' })).toBeTruthy();
    unmount();
    const { container } = asking(resend, true, true, 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });
});
