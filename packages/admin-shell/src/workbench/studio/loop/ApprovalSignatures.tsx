import { useLocale, useT } from '@buffcore/i18n/react';
import { captionText } from '../../../components/styles.ts';

export interface RuleSignatures {
  required: number;
  signed: readonly string[];
  waiting: readonly string[];
  until?: string;
}

/** Named or shared approvals explain their signers through the rule itself. */
export function hasRuleSigners(rule?: RuleSignatures): boolean {
  return !!rule && (rule.required > 1 || rule.signed.length > 0 || rule.waiting.length > 0);
}

/** A partial approval stays partial; this line reports the people still needed. */
export function ApprovalSignatures({ rule }: { rule?: RuleSignatures }) {
  const t = useT();
  const { locale } = useLocale();
  if (!rule) return null;
  const number = new Intl.NumberFormat(locale);
  const list = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
  const until =
    rule.until &&
    new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
      new Date(rule.until),
    );
  return (
    <p style={{ ...captionText, margin: 0, fontWeight: 'var(--weight-regular)' }}>
      {t('studio.drawn.signed', {
        count: number.format(rule.signed.length),
        required: number.format(rule.required),
        names: list.format([...rule.signed]),
      })}
      {rule.waiting.length > 0 &&
        t('studio.drawn.waiting', { names: list.format([...rule.waiting]) })}
      {until && t('studio.drawn.until', { day: until })}
    </p>
  );
}
