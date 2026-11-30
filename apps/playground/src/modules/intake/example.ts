import { createI18n } from '@buffcore/i18n';
import en from './locales/en.ts';
import es from './locales/es.ts';

const id = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** Synthetic respondents, each in their own account: consent is personal within that account. */
export const RESPONDENTS = [
  { userId: id(605), accountId: id(615), frequency: 'weekly', agreed: true },
  { userId: id(601), accountId: id(611), frequency: 'weekly', agreed: true },
  { userId: id(602), accountId: id(612), frequency: 'weekly', agreed: false },
  { userId: id(603), accountId: id(613), frequency: 'monthly', agreed: true },
  { userId: id(604), accountId: id(614), frequency: 'rarely', agreed: true },
] as const;

export const exampleI18n = createI18n({ catalogs: [{ en, es }] });
export const exampleBody = (locale = 'en') => {
  const t = exampleI18n.forLocale(locale);
  return {
    recipients: RESPONDENTS.filter((r) => r.frequency === 'weekly' && r.agreed).map(
      (r) => r.userId,
    ),
    subject: t('intake.example.subject'),
    message: t('intake.example.message'),
  };
};
