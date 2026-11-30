// Automation › Rules, read from the rules package's routes: every action and its rules in words.
// Edit opens one action's rules in a sheet; saving them, or going back to the package's defaults,
// asks first, saying the rules in force from then on in order. It takes over from Dials.
import { listRules, type RuleRow, setRules } from '@buffcore/contracts/rules';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { type ConfirmSpec, useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { ruleFieldsOf } from '../approvals/map.ts';
import { useLookup } from '../inbox/queue-lookup.ts';
import type { Lookup } from '../inbox/queue-map.ts';
import { RuleSheet } from './RuleSheet.tsx';
import { RulesView } from './RulesView.tsx';
import type { ActionRule, RuleAction, RuleRole } from './types.ts';
import { useRuleRoles } from './useRuleRoles.ts';
import { useRuleWords } from './words.ts';

/** The server's row as the view shows it: fields and the person who changed it in words. */
export function ruleAction(row: RuleRow, l: Lookup): RuleAction {
  return {
    key: row.action,
    title: row.title,
    group: row.action.split('.')[0] ?? row.action,
    risk: row.risk,
    alwaysHuman: row.alwaysHuman,
    rules: row.rules,
    defaults: row.defaults,
    changed: row.changedAt ? { by: l.operator(row.changedBy ?? ''), at: row.changedAt } : null,
    fields: ruleFieldsOf(row, l),
  };
}

interface Editing {
  action: RuleAction;
  draft: ActionRule[];
  open: number | null;
}

/** One action's rules being changed, and the question asked before they are saved. */
function Editor(props: {
  editing: Editing;
  roles: readonly RuleRole[];
  onChange: (editing: Editing | null) => void;
  ask: (spec: ConfirmSpec) => void;
  save: (rules: ActionRule[] | null) => Promise<unknown>;
}) {
  const { editing, roles, onChange, ask, save } = props;
  const { action, draft } = editing;
  const t = useT();
  const words = useRuleWords({ fields: action.fields, roles });
  const set = (next: ActionRule[], open: number | null = editing.open) =>
    onChange({ ...editing, draft: next, open });
  const said = (rules: readonly ActionRule[]) =>
    rules.length
      ? rules.map((rule, i) => t('admin.rules.ask.rule', { n: i + 1, rule: words.sentence(rule) }))
      : [t('admin.rules.noRules')];
  const askSave = (rules: ActionRule[] | null, ok: string) =>
    ask({
      title: t('admin.rules.ask.title', { action: action.title }),
      changes: said(rules ?? action.defaults),
      undo: t('admin.rules.ask.undo'),
      ok,
      run: async () => {
        await save(rules);
        onChange(null);
      },
    });
  return (
    <RuleSheet
      action={action}
      roles={roles}
      draft={draft}
      open={editing.open}
      onOpen={(open) => onChange({ ...editing, open })}
      onRule={(i, rule) => set(draft.map((r, j) => (j === i ? rule : r)))}
      onAdd={() => set([...draft, { do: 'approve' }], draft.length)}
      onRemove={(i) =>
        set(
          draft.filter((_, j) => j !== i),
          null,
        )
      }
      onDefaults={() => askSave(null, t('admin.rules.sheet.defaults'))}
      onSave={() => askSave(draft, t('admin.rules.sheet.save'))}
      onClose={() => onChange(null)}
    />
  );
}

export function RulesScreen() {
  const { api } = useAdmin();
  const read = useRoute(api, listRules, {});
  const write = useAction(api, setRules, [listRules.path]);
  const confirm = useConfirm(useDescribeError());
  const l = useLookup();
  const [editing, setEditing] = useState<Editing | null>(null);
  const roles = useRuleRoles();
  const actions = (read.data?.items ?? []).map((row) => ruleAction(row, l));
  const state = read.isPending ? (
    <Loading />
  ) : read.error ? (
    <ErrorState error={read.error} onRetry={() => void read.refetch()} />
  ) : undefined;

  const overlay =
    confirm.dialog ??
    (editing && (
      <Editor
        editing={editing}
        roles={roles}
        onChange={setEditing}
        ask={confirm.ask}
        save={(rules) =>
          write.mutateAsync({ params: { action: editing.action.key }, body: { rules } })
        }
      />
    ));
  return (
    <RulesView
      actions={actions}
      roles={roles}
      onEdit={(action) => setEditing({ action, draft: [...action.rules], open: null })}
      notice={confirm.notice}
      overlay={overlay}
      {...(state ? { state } : {})}
    />
  );
}
