import { type EmailTemplate, errorAlert, renderEmail, signInCode } from '@buffcore/emails';
import { type App, sendMail } from '@buffcore/server';

const templates = { signInCode, errorAlert } as const;
type Templates = typeof templates;
type PropsOf<K extends keyof Templates> = Templates[K] extends EmailTemplate<infer P> ? P : never;

/** Render a core email in the recipient's language and send it. */
export async function sendTemplate<K extends keyof Templates>(
  app: App,
  key: K,
  props: PropsOf<K>,
  { to, locale }: { to: string; locale?: string | null | undefined },
): Promise<void> {
  const lang = locale ?? app.product.locales[0] ?? 'en';
  const template = templates[key] as EmailTemplate<PropsOf<K>>;
  const email = await renderEmail(template, props, {
    t: app.i18n.forLocale(lang),
    locale: lang,
    productName: app.product.name,
  });
  await sendMail(app, { to, ...email, template: template.key });
}
