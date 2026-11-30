// A role's actions in this account, by area, each a switch; or a new role of the account's own,
// with its name. A preset changed here can go back to the product's; a role of the account's own
// can go once nobody holds it. Saving asks first.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { SettingRow } from '../../components/SettingRow.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { Switch } from '../../components/Switch.tsx';
import { bodyText, monoText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import type { RightsAction, RightsRole } from './types.ts';

export interface RoleSheetProps {
  /** The role being changed; null for a new role of the account's own. */
  changing: RightsRole | null;
  /** The new role's name (its key, in lower case). */
  name?: string;
  /** The actions it gives, as they are being changed. */
  draft: readonly string[];
  actions: readonly RightsAction[];
  /** How many people hold it: a role of the account's own goes only when none do. */
  holders: number;
  onName: (name: string) => void;
  onToggle: (key: string, on: boolean) => void;
  /** Give the product's actions again (a preset changed here), or remove it (the account's own). */
  onUndo: () => void;
  onSave: () => void;
  onClose: () => void;
}

const heading = { ...bodyText, color: 'var(--text-strong)', fontWeight: 'var(--weight-semibold)' };
const key = { ...monoText, color: 'var(--text-muted)' };

/** The actions by area, in the order they come. */
function byGroup(actions: readonly RightsAction[]): [string, RightsAction[]][] {
  const groups = new Map<string, RightsAction[]>();
  for (const a of actions) groups.set(a.group, [...(groups.get(a.group) ?? []), a]);
  return [...groups];
}

function UndoButton({
  role,
  holders,
  onUndo,
}: { role: RightsRole | null } & Pick<RoleSheetProps, 'holders' | 'onUndo'>) {
  const t = useT();
  if (role?.preset && role.edited) {
    return (
      <Button variant="ghost" icon="rotate-ccw" onClick={onUndo}>
        {t('admin.rights.role.reset')}
      </Button>
    );
  }
  if (role && !role.preset) {
    return (
      <Button variant="danger" disabled={holders > 0} onClick={onUndo}>
        {t('admin.rights.role.remove')}
      </Button>
    );
  }
  return null;
}

export function RoleSheet(props: RoleSheetProps) {
  const {
    changing: role,
    name = '',
    draft,
    actions,
    holders,
    onName,
    onToggle,
    onSave,
    onClose,
  } = props;
  const t = useT();
  const changed =
    !role || draft.length !== role.actions.length || draft.some((k) => !role.actions.includes(k));
  return (
    <Sheet
      title={role ? t('admin.rights.role.title', { role: role.title }) : t('admin.rights.newRole')}
      onClose={onClose}
      footer={
        <>
          <UndoButton role={role} holders={holders} onUndo={props.onUndo} />
          <Button variant="ghost" onClick={onClose}>
            {t('admin.common.cancel')}
          </Button>
          <Button onClick={onSave} disabled={!changed || (!role && !name)}>
            {t('admin.rights.role.save')}
          </Button>
        </>
      }
    >
      {role ? (
        role.edited &&
        role.preset && <Banner tone="attention">{t('admin.rights.role.changedHere')}</Banner>
      ) : (
        <TextField
          label={t('admin.rights.role.name')}
          help={t('admin.rights.role.nameHelp')}
          value={name}
          onChange={onName}
          mono
        />
      )}
      {role && !role.preset && holders > 0 && (
        <span style={bodyText}>{t('admin.rights.role.held', { count: holders })}</span>
      )}
      {byGroup(actions).map(([group, list]) => (
        <div key={group}>
          <span style={heading}>{group}</span>
          {list.map((a, i) => (
            <SettingRow
              key={a.key}
              first={i === 0}
              label={a.title}
              help={
                <span translate="no" style={key}>
                  {a.key}
                </span>
              }
            >
              <Switch
                label={a.title}
                on={draft.includes(a.key)}
                onChange={(on) => onToggle(a.key, on)}
              />
            </SettingRow>
          ))}
        </div>
      ))}
    </Sheet>
  );
}
