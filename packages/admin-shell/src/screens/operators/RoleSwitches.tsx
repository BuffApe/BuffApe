// One switch per role: used to add an operator and to change an operator's roles.
import { SettingRow } from '../../components/SettingRow.tsx';
import { Switch } from '../../components/Switch.tsx';
import { useRoleLabel } from '../../hooks.ts';

export function RoleSwitches({
  roles,
  value,
  onChange,
  locked,
  lockedHelp,
}: {
  roles: readonly string[];
  value: readonly string[];
  onChange: (roles: string[]) => void;
  /** A role that can't be switched off here, with why. */
  locked?: string;
  lockedHelp?: string;
}) {
  const roleLabel = useRoleLabel();
  return (
    <div>
      {roles.map((role, i) => {
        const on = value.includes(role);
        const isLocked = role === locked && on;
        return (
          <SettingRow
            key={role}
            label={roleLabel(role)}
            first={i === 0}
            {...(isLocked && lockedHelp ? { help: lockedHelp } : {})}
          >
            <Switch
              label={roleLabel(role)}
              on={on}
              disabled={isLocked}
              onChange={(next) =>
                onChange(next ? [...value, role] : value.filter((r) => r !== role))
              }
            />
          </SettingRow>
        );
      })}
    </div>
  );
}
