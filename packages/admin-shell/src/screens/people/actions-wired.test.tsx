// People's safe actions, wired (v0.6): resending the email check on an account and pausing and
// resuming a profile each ask first, then write; the page shows the change without reading the
// person again (that read is recorded). Made-up people only.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { account, profile, startConsole } from '../../test/people.tsx';

const [, max] = account.members;
const readAccount = `GET /v1/admin/accounts/${account.id}`;
const resend = `POST /v1/admin/accounts/${account.id}/members/${max?.userId}/email-check`;
const readProfile = `GET /v1/admin/profiles/${profile.id}`;
const pause = `POST /v1/admin/profiles/${profile.id}/pause`;
const resume = `POST /v1/admin/profiles/${profile.id}/resume`;
const PAUSED_AT = '2026-10-13T08:15:00.000Z';

describe('People › Account › resend the email check', () => {
  it('marks the unconfirmed member, asks first, then sends; a refusal says why', async () => {
    let refuse = false;
    const api = startConsole(
      {
        [readAccount]: () => ({ body: account }),
        [resend]: () =>
          refuse
            ? {
                status: 409,
                body: { code: 'email_confirmed', messageKey: 'identity.errors.emailConfirmed' },
              }
            : { body: { ok: true } },
      },
      `/people/accounts?account=${account.id}`,
    );
    const members = await screen.findByRole('table', { name: 'Members of this account' });
    // Only Max hasn't confirmed: one badge, one button.
    expect(within(members).getAllByText('Not confirmed')).toHaveLength(1);
    const sent = () => api.calls.filter((c) => c.key === resend).length;

    fireEvent.click(within(members).getByRole('button', { name: 'Resend the email check' }));
    let dialog = await screen.findByRole('dialog');
    within(dialog).getByText(`Resend the email check to ${max?.name}?`);
    within(dialog).getByText(`${max?.email} gets a new 6-digit code to confirm the address.`);
    within(dialog).getByText('An earlier code stops working.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(sent()).toBe(0);

    fireEvent.click(within(members).getByRole('button', { name: 'Resend the email check' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resend the email check' }));
    expect(await screen.findByText(`Email check sent to ${max?.email}.`)).toBeTruthy();
    expect(sent()).toBe(1);
    // Sending changes nothing on the page: the account (an audited read) isn't read again.
    expect(api.calls.filter((c) => c.key === readAccount)).toHaveLength(1);

    refuse = true;
    fireEvent.click(within(members).getByRole('button', { name: 'Resend the email check' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resend the email check' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBeTruthy();
  });
});

describe('People › Profile › pause and resume', () => {
  it('asks first, pauses, shows since when; resumes the same way', async () => {
    const api = startConsole(
      {
        [readProfile]: () => ({ body: { ...profile, pausedAt: null } }),
        [pause]: () => ({ body: { pausedAt: PAUSED_AT } }),
        [resume]: () => ({ body: { pausedAt: null } }),
      },
      `/people/profiles?profile=${profile.id}`,
      { features: ['profiles'] },
    );
    expect(await screen.findByText('Active')).toBeTruthy();
    const name = profile.displayName;

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    let dialog = await screen.findByRole('dialog');
    within(dialog).getByText(`Pause ${name}?`);
    within(dialog).getByText(`No new live session starts for ${name}.`);
    within(dialog).getByText('Recorded in the audit log.');
    expect(api.calls.some((c) => c.key === pause)).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
    expect(await screen.findByText(`${name} is paused.`)).toBeTruthy();
    expect(screen.getByText(`Paused since ${formatDateTime('en', PAUSED_AT)}`)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    dialog = await screen.findByRole('dialog');
    within(dialog).getByText(`Resume ${name}?`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resume' }));
    expect(await screen.findByText(`${name} can be used again.`)).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Active')).toBeTruthy());
    expect(api.calls.filter((c) => c.key === pause || c.key === resume)).toHaveLength(2);
    // The profile (an audited read) was read once, when the page opened.
    expect(api.calls.filter((c) => c.key === readProfile)).toHaveLength(1);
  });

  it('opens a paused profile as paused', async () => {
    startConsole(
      { [readProfile]: () => ({ body: { ...profile, pausedAt: PAUSED_AT } }) },
      `/people/profiles?profile=${profile.id}`,
      { features: ['profiles'] },
    );
    expect(await screen.findByText(`Paused since ${formatDateTime('en', PAUSED_AT)}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
  });
});
