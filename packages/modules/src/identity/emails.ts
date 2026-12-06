import {
  accountExists,
  type EmailTemplate,
  newDeviceCode,
  passwordChanged,
  passwordResetCode,
  renderEmail,
  signInCode,
} from '@buffcore/emails';
import { type App, sendMail } from '@buffcore/server';

/**
 * Identity's emails go out after the answer, in the person's language: an address with an
 * account then answers as fast as one without. A failure reaches the log and error tracking.
 */
function sendLater<P>(
  app: App,
  to: string,
  template: EmailTemplate<P>,
  props: P,
  only?: () => Promise<boolean>,
): void {
  void (async () => {
    if (only && !(await only())) return;
    await send(app, to, template, props);
  })().catch((error: unknown) => mailFailed(app, error, template.key));
}

/** An email that didn't go: the log and error tracking hear of it, never its address or text. */
export async function mailFailed(app: App, error: unknown, template: string): Promise<void> {
  app.log.error({ error: { message: String(error) }, template }, 'email failed');
  const report = { source: 'api' as const, where: 'identity', release: app.env.APE_RELEASE };
  await app.hooks.call('server.onError', error, report, app).catch(() => undefined);
}

async function send<P>(app: App, to: string, template: EmailTemplate<P>, props: P) {
  const rows = await app.orm.em
    .fork()
    .execute<{ locale: string | null }[]>('select locale from users where email = ?', [to]);
  const locale = rows[0]?.locale ?? app.product.locales[0] ?? 'en';
  const email = await renderEmail(template, props, {
    t: app.i18n.forLocale(locale),
    locale,
    productName: app.product.name,
  });
  await sendMail(app, { to, ...email, template: template.key });
}

/** A code the sign-in library made: a password reset code, or one to sign in or check an address. */
export function sendCode(
  app: App,
  to: string,
  type: string,
  props: { code: string; minutes: number },
  only?: () => Promise<boolean>,
): void {
  sendLater(app, to, type === 'forget-password' ? passwordResetCode : signInCode, props, only);
}

/** The code that confirms a member's new device, after the answer that asks for it. */
export function sendNewDeviceCode(
  app: App,
  to: string,
  props: { code: string; minutes: number; browser: string | null; system: string | null },
): void {
  sendLater(app, to, newDeviceCode, props);
}

/** Tell a person their password was just changed, so a change they didn't make is noticed. */
export function sendPasswordChanged(app: App, to: string): void {
  sendLater(app, to, passwordChanged, {});
}

/** Tell an address that already has an account, which someone signed up with, to sign in. */
export function sendAccountExists(app: App, to: string): void {
  sendLater(app, to, accountExists, {});
}
