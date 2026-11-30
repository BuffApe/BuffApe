// "Your sign-in": the signed-in operator's own two-step sign-in and passkeys, reached from the
// operator menu. A passkey can be added only once two-step sign-in is on (its backup codes are the
// way back in). A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { SettingRow } from '../../components/SettingRow.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { Passkey, PasskeyPolicy } from './types.ts';

export interface YourSignInViewProps {
  product: string;
  /** `signIn.operators.passkeys`. */
  policy: PasskeyPolicy;
  twoFactor: { enabled: boolean; backupCodesLeft: number };
  /** Oldest first. */
  passkeys: readonly Passkey[];
  /** Opens the sheet that adds one. */
  onAdd: () => void;
  /** False where the browser cannot add one (the page is at an IP number): no button. Default true. */
  canAdd?: boolean;
  /** Asks first, then removes. */
  onRemove: (passkey: Passkey) => void;
  /** Opens two-step setup (TwoFactorSetupView). */
  onSetUpTwoStep: () => void;
  /** The sheet that adds a passkey, or the question asked before removing one. */
  overlay?: ReactNode;
  /** What the last change said. */
  notice?: string;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

export function YourSignInView({
  product,
  policy,
  twoFactor,
  passkeys,
  onAdd,
  canAdd = true,
  onRemove,
  onSetUpTwoStep,
  overlay,
  notice,
}: YourSignInViewProps) {
  const t = useT();
  const f = useFormat();
  const required = policy === 'require';
  return (
    <Page title={t('admin.you.title')} sub={t('admin.you.sub', { product })} audit={false}>
      {notice && <Banner tone="success">{notice}</Banner>}
      <Panel
        title={t('admin.you.twoStep.title')}
        action={
          twoFactor.enabled ? (
            <Badge tone="success" icon="shield-check">
              {t('admin.operators.twoStepOn')}
            </Badge>
          ) : (
            <Badge tone="attention" icon="triangle-alert">
              {t('admin.operators.twoStepOff')}
            </Badge>
          )
        }
      >
        <span style={bodyText}>
          {twoFactor.enabled ? t('admin.you.twoStep.on') : t('admin.you.twoStep.off')}
        </span>
        {twoFactor.enabled ? (
          <span style={caption}>
            {t('admin.you.twoStep.codes', { count: twoFactor.backupCodesLeft })}
          </span>
        ) : (
          <div>
            <Button variant="secondary" icon="smartphone" onClick={onSetUpTwoStep}>
              {t('admin.you.twoStep.set')}
            </Button>
          </div>
        )}
      </Panel>
      <Panel
        title={t('admin.you.passkeys.title')}
        action={
          twoFactor.enabled &&
          canAdd && (
            <Button size="sm" variant="secondary" icon="plus" onClick={onAdd}>
              {t('admin.you.passkeys.add')}
            </Button>
          )
        }
      >
        <span style={bodyText}>{t('admin.you.passkeys.intro')}</span>
        {!twoFactor.enabled && (
          <Banner tone="info" icon="lock">
            {t('admin.you.passkeys.needsTwoStep')}
          </Banner>
        )}
        {twoFactor.enabled && passkeys.length === 0 && (
          <Banner tone={required ? 'attention' : 'info'}>
            {required ? t('admin.you.passkeys.noneRequire') : t('admin.you.passkeys.none')}
          </Banner>
        )}
        {twoFactor.enabled && passkeys.length === 1 && (
          <Banner tone="info">{t('admin.you.passkeys.one')}</Banner>
        )}
        {twoFactor.enabled && passkeys.length > 1 && required && (
          <span style={caption}>{t('admin.you.passkeys.require', { product })}</span>
        )}
        {passkeys.length > 0 && (
          <ul
            aria-label={t('admin.you.passkeys.list')}
            style={{ listStyle: 'none', margin: 0, padding: 0 }}
          >
            {passkeys.map((p, i) => (
              <li key={p.id}>
                <SettingRow
                  first={i === 0}
                  label={p.name}
                  help={[
                    t('admin.you.passkeys.added', { date: f.dateTime(p.createdAt) }),
                    p.lastUsedAt
                      ? t('admin.you.passkeys.used', { date: f.dateTime(p.lastUsedAt) })
                      : t('admin.you.passkeys.notUsed'),
                  ].join(' · ')}
                >
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={t('admin.you.passkeys.removeLabel', { name: p.name })}
                    onClick={() => onRemove(p)}
                  >
                    {t('admin.you.passkeys.remove')}
                  </Button>
                </SettingRow>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {overlay}
    </Page>
  );
}
