// Automation › Rules (E5) for prototype scenes: the list, one action's rules with one open, and
// the question asked before saving. Exported
// through `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { RuleSheet } from './RuleSheet.tsx';
import { RulesView } from './RulesView.tsx';
import type { ActionRule, RuleAction, RulesData } from './types.ts';
import { useRuleWords } from './words.ts';

export type * from './types.ts';
export { RulesView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface RulesSceneProps extends RulesData {
  /** One action's rules being changed: which, as changed so far, and the rule open. */
  editing?: { action: string; draft: readonly ActionRule[]; open?: number };
  /** Ask before the changed rules are saved. */
  asking?: boolean;
}

/** What saving says first: the rules in force from then on, in order, and how to undo it. */
function Asking({
  action,
  draft,
  roles,
}: {
  action: RuleAction;
  draft: readonly ActionRule[];
  roles: RulesData['roles'];
}) {
  const t = useT();
  const words = useRuleWords({ fields: action.fields, roles });
  return (
    <ConfirmDialog
      title={t('admin.rules.ask.title', { action: action.title })}
      changes={
        draft.length
          ? draft.map((rule, i) =>
              t('admin.rules.ask.rule', { n: i + 1, rule: words.sentence(rule) }),
            )
          : [t('admin.rules.noRules')]
      }
      undo={t('admin.rules.ask.undo')}
      ok={t('admin.rules.sheet.save')}
      onOk={noop}
      onCancel={noop}
    />
  );
}

function Overlay({ editing, asking, ...data }: RulesSceneProps) {
  const action = editing && data.actions.find((a) => a.key === editing.action);
  if (!action || !editing) return null;
  if (asking) return <Asking action={action} draft={editing.draft} roles={data.roles} />;
  return (
    <RuleSheet
      action={action}
      roles={data.roles}
      draft={editing.draft}
      open={editing.open ?? null}
      onOpen={noop}
      onRule={noop}
      onAdd={noop}
      onRemove={noop}
      onDefaults={noop}
      onSave={noop}
      onClose={noop}
    />
  );
}

/** The rules, with a sheet or a question as the props say. */
export function RulesScene(props: RulesSceneProps) {
  const { editing: _editing, asking: _asking, ...data } = props;
  return <RulesView {...data} onEdit={noop} overlay={<Overlay {...props} />} />;
}
