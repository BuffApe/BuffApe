// One action's rules in the editor: each in words, first match first, one open to change; add a
// rule, remove one, or go back to the package's defaults. Saving asks first.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { Button } from '../../components/Button.tsx';
import { Panel } from '../../components/Panel.tsx';
import { SettingRow } from '../../components/SettingRow.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { captionText } from '../../components/styles.ts';
import { RiskBadges } from '../automation/DialsView.tsx';
import { RuleForm } from './RuleForm.tsx';
import type { ActionRule, RuleAction, RuleRole } from './types.ts';
import { useRuleWords } from './words.ts';

export interface RuleSheetProps {
  action: RuleAction;
  roles: readonly RuleRole[];
  /** The rules as they are being changed, first match first. */
  draft: readonly ActionRule[];
  /** The rule open to change; null when none is. */
  open: number | null;
  onOpen: (index: number | null) => void;
  onRule: (index: number, rule: ActionRule) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  /** Go back to the package's defaults. */
  onDefaults: () => void;
  onSave: () => void;
  onClose: () => void;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const buttons = { display: 'flex', gap: 'var(--space-2)' } as const;
const form = { display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' } as const;

export function RuleSheet(props: RuleSheetProps) {
  const { action, roles, draft, open, onOpen, onRule, onAdd, onRemove } = props;
  const t = useT();
  const words = useRuleWords({ fields: action.fields, roles });
  const changed = JSON.stringify(draft) !== JSON.stringify(action.rules);
  return (
    <Sheet
      title={t('admin.rules.sheet.title', { action: action.title })}
      onClose={props.onClose}
      footer={
        <>
          {action.changed && (
            <Button variant="ghost" icon="rotate-ccw" onClick={props.onDefaults}>
              {t('admin.rules.sheet.defaults')}
            </Button>
          )}
          <Button variant="ghost" onClick={props.onClose}>
            {t('admin.common.cancel')}
          </Button>
          <Button onClick={props.onSave} disabled={!changed}>
            {t('admin.rules.sheet.save')}
          </Button>
        </>
      }
    >
      <RiskBadges row={action} />
      <span style={caption}>{t('admin.rules.sheet.help')}</span>
      {!draft.length && <span style={caption}>{t('admin.rules.noRules')}</span>}
      {draft.map((rule, i) =>
        i === open ? (
          <Panel
            key={`open ${JSON.stringify(rule)}`}
            title={t('admin.rules.sheet.ruleN', { n: i + 1 })}
            action={
              <Button size="sm" variant="ghost" icon="check" onClick={() => onOpen(null)}>
                {t('admin.common.done')}
              </Button>
            }
          >
            <div style={form}>
              <RuleForm
                action={action}
                roles={roles}
                rule={rule}
                onChange={(next) => onRule(i, next)}
              />
            </div>
          </Panel>
        ) : (
          <SettingRow
            key={JSON.stringify(rule)}
            first={i === 0}
            label={words.sentence(rule)}
            help={t('admin.rules.sheet.ruleN', { n: i + 1 })}
          >
            <span style={buttons}>
              <Button
                size="sm"
                variant="secondary"
                icon="pencil"
                aria-label={t('admin.rules.sheet.editN', { n: i + 1 })}
                onClick={() => onOpen(i)}
              >
                {t('admin.rules.edit')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon="x"
                aria-label={t('admin.rules.sheet.removeN', { n: i + 1 })}
                onClick={() => onRemove(i)}
              />
            </span>
          </SettingRow>
        ),
      )}
      <div>
        <Button variant="secondary" icon="plus" onClick={onAdd}>
          {t('admin.rules.sheet.add')}
        </Button>
      </div>
      {action.defaults.length > 0 && action.changed && (
        <div>
          <Badge>{t('admin.rules.sheet.defaultsWere')}</Badge>
          {action.defaults.map((rule) => (
            <span key={JSON.stringify(rule)} style={{ ...caption, display: 'block' }}>
              {words.sentence(rule)}
            </span>
          ))}
        </div>
      )}
    </Sheet>
  );
}
