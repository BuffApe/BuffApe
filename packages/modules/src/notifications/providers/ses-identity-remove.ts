import { type App, domainOfAddress, fromAddress, type ServiceFields } from '@buffcore/server';
import { call } from './ses-call.ts';
import { checkDomain, failed, IdentityRefusal, owned, read, SMALL } from './ses-identity.ts';

/**
 * Remove an identity of this account's that is not usable for sending yet (a typo must not stay
 * for good): only one associated with the account's tenant, never the service's own domain, and
 * never one SES lists as verified for sending, whatever its DKIM or MAIL FROM says (mail may be
 * sending from it).
 */
export async function removeIdentity(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
  domain: string,
): Promise<void> {
  checkDomain(domain);
  if (domain === domainOfAddress(fromAddress(fields.from ?? ''))) throw new IdentityRefusal('own');
  try {
    if (!(await owned(app, fields, account)).domains.has(domain)) {
      throw new IdentityRefusal('notFound');
    }
    const identity = await read(app, fields, domain);
    if (identity.VerificationStatus === 'SUCCESS' || identity.VerifiedForSendingStatus === true) {
      throw new IdentityRefusal('verified');
    }
    await call(app, fields, {
      method: 'DELETE',
      path: `/v2/email/identities/${domain}`,
      max: SMALL,
      tolerate: ['NotFoundException'],
    });
  } catch (error) {
    throw failed(error);
  }
}
