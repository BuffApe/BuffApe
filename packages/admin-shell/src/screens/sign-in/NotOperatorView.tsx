// The message for people who sign in but aren't operators.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import type { Environment } from '../../components/EnvBadge.tsx';
import { bodyText } from '../../components/styles.ts';
import { AuthCard } from './AuthCard.tsx';

export interface NotOperatorViewProps {
  product: string;
  env: Environment;
  email: string;
  onSignOut: () => void;
}

export function NotOperatorView({ product, env, email, onSignOut }: NotOperatorViewProps) {
  const t = useT();
  return (
    <AuthCard product={product} env={env} title={t('admin.notOperator.title')}>
      <span style={bodyText}>{t('admin.notOperator.body', { email })}</span>
      <div>
        <Button variant="secondary" icon="log-out" onClick={onSignOut}>
          {t('admin.common.signOut')}
        </Button>
      </div>
    </AuthCard>
  );
}
