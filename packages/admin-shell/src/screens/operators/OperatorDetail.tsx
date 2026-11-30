// One operator: their facts, their roles, and enable or disable.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { KV } from '../../components/KV.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { RoleSwitches } from './RoleSwitches.tsx';
import type { Operator, Status } from './types.ts';

export interface OperatorDetailProps {
  operator: Operator;
  availableRoles: readonly string[];
  /** The signed-in operator can't disable themselves or drop their own Owner role. */
  isSelf: boolean;
  onSaveRoles: (operator: Operator, roles: string[]) => void;
  onSetStatus: (operator: Operator, status: Status) => void;
  /** Present while passkeys are required: an Owner resets another operator's sign-in. */
  onResetSignIn?: (operator: Operator) => void;
  /** How many passkeys this operator has, shown first in the reset panel. */
  passkeys?: number;
}

export function OperatorDetail({
  operator,
  availableRoles,
  isSelf,
  onSaveRoles,
  onSetStatus,
  onResetSignIn,
  passkeys,
}: OperatorDetailProps) {
  const t = useT();
  const f = useFormat();
  const [roles, setRoles] = useState<string[]>([...operator.roles]);
  const changed =
    roles.length !== operator.roles.length || roles.some((r) => !operator.roles.includes(r));
  return (
    <>
      <Panel title={operator.name || operator.email}>
        <KV
          items={[
            [t('admin.operators.email'), operator.email],
            [
              t('admin.operators.cols.twoStep'),
              operator.twoFactorEnabled
                ? t('admin.operators.twoStepOn')
                : t('admin.operators.twoStepOff'),
            ],
            [
              t('admin.operators.cols.lastActive'),
              operator.lastActiveAt
                ? f.dateTime(operator.lastActiveAt)
                : t('admin.operators.never'),
            ],
            [t('admin.operators.cols.status'), t(`admin.operators.status.${operator.status}`)],
          ]}
        />
      </Panel>
      <Panel title={t('admin.operators.rolesLabel')}>
        <RoleSwitches
          roles={availableRoles}
          value={roles}
          onChange={setRoles}
          {...(isSelf ? { locked: 'owner', lockedHelp: t('admin.operators.selfKeepOwner') } : {})}
        />
        {roles.length === 0 && (
          <span style={{ ...captionText, color: 'var(--error-ink)' }}>
            {t('admin.operators.noRoles')}
          </span>
        )}
        <div>
          <Button
            variant="secondary"
            disabled={!changed || roles.length === 0}
            onClick={() => onSaveRoles(operator, roles)}
          >
            {t('admin.operators.saveRoles')}
          </Button>
        </div>
      </Panel>
      {onResetSignIn && (
        <Panel title={t('admin.operators.reset.title')}>
          <KV
            items={[
              [
                t('admin.operators.reset.passkeysLabel'),
                passkeys === undefined
                  ? t('admin.status.unknown')
                  : t('admin.operators.reset.passkeys', { count: passkeys }),
              ],
              [
                t('admin.operators.cols.twoStep'),
                operator.twoFactorEnabled
                  ? t('admin.operators.twoStepOn')
                  : t('admin.operators.twoStepOff'),
              ],
            ]}
          />
          <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
            {t('admin.operators.reset.body', {
              name: operator.name || operator.email,
              state: passkeys === 0 ? 'none' : 'some',
            })}
          </span>
          <div>
            <Button
              variant="secondary"
              icon="rotate-ccw"
              disabled={isSelf}
              onClick={() => onResetSignIn(operator)}
            >
              {t('admin.operators.reset.button')}
            </Button>
          </div>
          {isSelf && <span style={captionText}>{t('admin.operators.reset.self')}</span>}
        </Panel>
      )}
      <Panel title={t('admin.operators.access')}>
        {operator.status === 'active' ? (
          <>
            <Button
              variant="danger"
              icon="lock"
              disabled={isSelf}
              onClick={() => onSetStatus(operator, 'disabled')}
            >
              {t('admin.operators.disable')}
            </Button>
            {isSelf && <span style={captionText}>{t('admin.operators.selfNoDisable')}</span>}
          </>
        ) : (
          <div>
            <Button variant="secondary" onClick={() => onSetStatus(operator, 'active')}>
              {t('admin.operators.enable')}
            </Button>
          </div>
        )}
      </Panel>
    </>
  );
}
