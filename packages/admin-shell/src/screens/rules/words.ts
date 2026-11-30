// How a rule reads in words: who it is about, when it holds, and what the call does. The rules
// editor and the approvals screen both say a rule this way.
import { formatList } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useFormat } from '../../hooks.ts';
import type { ActionRule, Comparison, RuleField, RuleRole, RuleWho } from './types.ts';

export const OWNER = 'owner';

/** The comparisons as their catalog keys name them. */
export const COMPARISON_KEY: Record<Comparison, string> = {
  '=': 'eq',
  '!=': 'ne',
  '>': 'gt',
  '>=': 'gte',
  '<': 'lt',
  '<=': 'lte',
};

/** The choices of who a rule is about, as the editor offers them: `''` is anyone. */
export const WHO_CHOICES: readonly string[] = [
  '',
  'people',
  'machines,agents',
  'machines',
  'agents',
];

export const whoValue = (who?: readonly RuleWho[]) => (who ? who.join(',') : '');

/** A rule that could let a machine or an agent run the action at once. */
export const reachesMachines = (who?: readonly RuleWho[]) =>
  !who || who.includes('machines') || who.includes('agents');

export function useRuleWords({
  fields,
  roles,
}: {
  fields: readonly RuleField[];
  roles: readonly RuleRole[];
}) {
  const t = useT();
  const f = useFormat();
  const { locale } = useLocale();
  const who = (list?: readonly RuleWho[]) =>
    list ? f.list(list.map((w) => t(`admin.rules.who.${w}`))) : t('admin.rules.who.anyone');
  const value = (v: string | number | boolean) => {
    if (typeof v === 'number') return f.number(v);
    if (typeof v === 'boolean') return t(v ? 'admin.rules.yes' : 'admin.rules.no');
    return t('admin.rules.quoted', { text: v });
  };
  const field = (key: string) => fields.find((x) => x.key === key)?.label ?? key;
  const condition = ([key, comparison, expected]: NonNullable<ActionRule['when']>[number]) =>
    t(`admin.rules.compare.${COMPARISON_KEY[comparison]}`, {
      field: field(key),
      value: value(expected),
    });
  const when = (rule: ActionRule) =>
    rule.when?.length ? f.list(rule.when.map(condition)) : t('admin.rules.everyCall');
  const roleTitle = (key: string) => roles.find((r) => r.key === key)?.title ?? key;
  /** Who may approve, any one of them: the Owner always, then the rule's roles. */
  const approvers = (rule: Pick<ActionRule, 'approvers'>) => {
    const keys = [OWNER, ...(rule.approvers ?? []).filter((k) => k !== OWNER)];
    return formatList(locale, keys.map(roleTitle), 'disjunction');
  };
  const does = (rule: ActionRule) => {
    if (rule.do === 'run') return t('admin.rules.does.run');
    if (rule.do === 'refuse') return t('admin.rules.does.refuse');
    return t(rule.edit ? 'admin.rules.does.approveEdit' : 'admin.rules.does.approve', {
      approvers: approvers(rule),
    });
  };
  return {
    who,
    when,
    does,
    approvers,
    roleTitle,
    condition,
    /** The whole rule in a sentence: "For machines and agents, when Amount is more than 100: …". */
    sentence: (rule: ActionRule) =>
      rule.when?.length
        ? t('admin.rules.sentence', { who: who(rule.who), when: when(rule), does: does(rule) })
        : t('admin.rules.sentenceAll', { who: who(rule.who), does: does(rule) }),
  };
}
