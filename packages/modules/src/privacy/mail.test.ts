import { uuidv7 } from '@buffcore/db';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccountMember, User } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { runDeletion } from './deletion.ts';
import { PrivacyRequest } from './entities.ts';
import { askDeletion, askExport } from './requests.ts';
import { type PrivacyTest, setUp } from './test/setup.ts';

const accountId = MINIMAL.account.id;
const people = ['owner', 'viewer', 'admin', ''].map((role) => ({ id: uuidv7(), role }));
const email = (id: string) => `${id}@example.test`;
const owners = [
  MINIMAL.member.email,
  ...people.filter((person) => person.role === 'owner').map((person) => email(person.id)),
].sort();
const members = [
  MINIMAL.member.email,
  ...people.filter((person) => person.role !== '').map((person) => email(person.id)),
].sort();

describe('privacy email audiences', () => {
  let p: PrivacyTest;
  const recipients = (template: string) =>
    p.t.app.outbox
      .filter((mail) => mail.template === template)
      .map((mail) => mail.to)
      .sort();

  beforeAll(async () => {
    p = await setUp();
    const em = p.t.app.orm.em.fork();
    for (const { id, role } of people) {
      em.create(User, {
        id,
        name: 'Made-up Person',
        email: email(id),
        emailVerified: true,
        locale: 'es',
      });
      em.create(AccountMember, {
        accountId,
        userId: id,
        role,
        rights: role
          ? []
          : [{ gives: 'identity.list_rights', part: { type: 'profile', id: uuidv7() } }],
      });
    }
    await em.flush();
  });
  afterAll(async () => {
    await p?.close();
  });

  it('emails export-ready links only to the account Owners, including for a system request', async () => {
    await askExport(p.t.app.ctx(), accountId);
    await drainJobs(p.t.app);
    expect(recipients('emails.privacyExportReady')).toEqual(owners);
    const spanish = p.t.app.outbox.find(
      (mail) => mail.template === 'emails.privacyExportReady' && mail.to !== MINIMAL.member.email,
    );
    expect(spanish?.subject).toBe('Tus datos de test están listos para descargar');
  });

  it('keeps deletion-asked and deletion-done emails going to every account-role member', async () => {
    const asked = await askDeletion(p.t.app.ctx(), accountId);
    await drainJobs(p.t.app);
    expect(recipients('emails.privacyDeletionAsked')).toEqual(members);
    await p.t.app.orm.em.fork().nativeUpdate(PrivacyRequest, asked.id, { holdUntil: new Date(0) });
    await runDeletion({ requestId: asked.id }, p.t.app.ctx());
    expect(recipients('emails.privacyDeletionDone')).toEqual(members);
  });
});
