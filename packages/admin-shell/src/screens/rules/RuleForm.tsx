// One rule open in the editor: who it is about, when it holds (field, comparison, value), what
// the call does (run, wait for a person, or refuse), who may approve, and whether they may edit
// first. On an always-human action, a rule that reaches machines or agents never offers "run".
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Choice } from '../../components/Choice.tsx';
import { Select } from '../../components/Select.tsx';
import { SettingRow } from '../../components/SettingRow.tsx';
import { Switch } from '../../components/Switch.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import type { ActionRule, Comparison, RuleAction, RuleDo, RuleRole, RuleWho } from './types.ts';
import { COMPARISON_KEY, OWNER, reachesMachines, WHO_CHOICES, whoValue } from './words.ts';

export interface RuleFormProps {
  action: RuleAction;
  roles: readonly RuleRole[];
  rule: ActionRule;
  /** The rule as changed. */
  onChange: (rule: ActionRule) => void;
}

type Condition = NonNullable<ActionRule['when']>[number];

const heading = { ...bodyText, color: 'var(--text-strong)', fontWeight: 'var(--weight-semibold)' };
const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const conditionRow = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr) auto',
  gap: 'var(--space-2)',
  alignItems: 'end',
} as const;

/** A rule with `approvers` and `edit` only where it waits for a person. */
function withDo(rule: ActionRule, next: RuleDo): ActionRule {
  const { approvers: _a, edit: _e, ...rest } = rule;
  return next === 'approve'
    ? { ...rest, do: next, edit: rule.edit ?? false }
    : { ...rest, do: next };
}

function Conditions({ action, rule, onChange }: Omit<RuleFormProps, 'roles'>) {
  const t = useT();
  const when = rule.when ?? [];
  const set = (list: readonly Condition[]) => {
    const { when: _w, ...rest } = rule;
    onChange(list.length ? { ...rest, when: [...list] } : rest);
  };
  const change = (i: number, next: Condition) => set(when.map((c, j) => (j === i ? next : c)));
  const fields = action.fields.map((x) => ({ value: x.key, label: x.label }));
  const comparisons = (Object.keys(COMPARISON_KEY) as Comparison[]).map((c) => ({
    value: c,
    label: t(`admin.rules.comparison.${COMPARISON_KEY[c]}`),
  }));
  return (
    <>
      <span style={heading}>{t('admin.rules.form.when')}</span>
      {!when.length && <span style={caption}>{t('admin.rules.everyCallHelp')}</span>}
      {when.map(([field, comparison, value], i) => (
        <div key={JSON.stringify([field, comparison])} style={conditionRow}>
          <Select
            label={t('admin.rules.form.field')}
            value={field}
            options={fields}
            onChange={(next) => change(i, [next, comparison, value])}
            style={{ gridColumn: '1 / -1' }}
          />
          <Select
            label={t('admin.rules.form.comparison')}
            value={comparison}
            options={comparisons}
            onChange={(next) => change(i, [field, next as Comparison, value])}
          />
          <TextField
            label={t('admin.rules.form.value')}
            value={String(value)}
            onChange={(next) => change(i, [field, comparison, next])}
          />
          <Button
            variant="ghost"
            icon="x"
            aria-label={t('admin.rules.form.removeCondition')}
            onClick={() => set(when.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <div>
        <Button
          variant="secondary"
          size="sm"
          icon="plus"
          disabled={!action.fields.length}
          onClick={() => set([...when, [action.fields[0]?.key ?? '', '=', '']])}
        >
          {t('admin.rules.form.addCondition')}
        </Button>
      </div>
    </>
  );
}

function Approvers({ roles, rule, onChange }: Omit<RuleFormProps, 'action'>) {
  const t = useT();
  const chosen = rule.approvers ?? [];
  const toggle = (key: string, on: boolean) => {
    const next = on ? [...chosen, key] : chosen.filter((k) => k !== key);
    const { approvers: _a, ...rest } = rule;
    onChange(next.length ? { ...rest, approvers: next } : rest);
  };
  return (
    <div>
      <span style={heading}>{t('admin.rules.form.approvers')}</span>
      {roles.map((role, i) => (
        <SettingRow
          key={role.key}
          first={i === 0}
          label={role.title}
          help={role.key === OWNER ? t('admin.rules.form.ownerAlways') : undefined}
        >
          <Switch
            label={role.title}
            on={role.key === OWNER || chosen.includes(role.key)}
            disabled={role.key === OWNER}
            onChange={(on) => toggle(role.key, on)}
          />
        </SettingRow>
      ))}
      <SettingRow label={t('admin.rules.form.edit')} help={t('admin.rules.form.editHelp')}>
        <Switch
          label={t('admin.rules.form.edit')}
          on={rule.edit ?? false}
          onChange={(edit) => onChange({ ...rule, edit })}
        />
      </SettingRow>
    </div>
  );
}

export function RuleForm({ action, roles, rule, onChange }: RuleFormProps) {
  const t = useT();
  const noRun = action.alwaysHuman && reachesMachines(rule.who);
  const dos: RuleDo[] = noRun ? ['approve', 'refuse'] : ['run', 'approve', 'refuse'];
  const setWho = (value: string) => {
    const { who: _w, ...rest } = rule;
    const next: ActionRule = value ? { ...rest, who: value.split(',') as RuleWho[] } : rest;
    const blocked = action.alwaysHuman && reachesMachines(next.who) && next.do === 'run';
    onChange(blocked ? withDo(next, 'approve') : next);
  };
  return (
    <>
      <Select
        label={t('admin.rules.form.who')}
        value={whoValue(rule.who)}
        options={WHO_CHOICES.map((value) => ({
          value,
          label: t(`admin.rules.whoChoice.${value ? value.replace(',', '-') : 'anyone'}`),
        }))}
        onChange={setWho}
      />
      <Conditions action={action} rule={rule} onChange={onChange} />
      <Choice
        label={t('admin.rules.form.do')}
        value={rule.do}
        options={dos.map((value) => ({
          value,
          label: t(`admin.rules.do.${value}`),
          help: t(`admin.rules.do.${value}Help`),
        }))}
        onChange={(next) => onChange(withDo(rule, next))}
      />
      {noRun && (
        <Banner tone="info" icon="lock" title={t('admin.rules.alwaysHuman.title')}>
          {t('admin.rules.alwaysHuman.body')}
        </Banner>
      )}
      {rule.do === 'approve' && <Approvers roles={roles} rule={rule} onChange={onChange} />}
    </>
  );
}
