import { useT } from '@buffcore/i18n/react';
import { Button, Text, useTextDir } from '@buffcore/ui';

/** The sign-in providers BuffCore offers besides email (E2). */
export type SignInProvider = 'apple' | 'google';

/** Apple first: Apple's rules ask that it be no less prominent than any other provider. */
const ORDER: readonly SignInProvider[] = ['apple', 'google'];

export interface ProviderButtonsProps {
  /**
   * The providers the Owner turned on. Google comes only with Apple: the shell never offers it
   * alone (App Store review guideline 4.8 asks for Apple, or an equally private option).
   */
  providers: readonly SignInProvider[];
  onProvider: (provider: SignInProvider) => void;
  busy?: boolean;
}

/**
 * "Continue with Apple" and "Continue with Google", each with its own mark and its owner's words,
 * then "or" before the email form. Nothing when no provider is on.
 */
export function ProviderButtons({ providers, onProvider, busy = false }: ProviderButtonsProps) {
  const t = useT();
  const textDir = useTextDir();
  const shown = ORDER.filter((p) => providers.includes(p));
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((p) => (
        <Button
          key={p}
          variant="secondary"
          icon={p}
          fullWidth
          disabled={busy}
          onPress={() => onProvider(p)}
        >
          {t(`shell.providers.${p}`)}
        </Button>
      ))}
      <Text variant="body-sm" color="text-muted" align="center" {...textDir}>
        {t('shell.providers.or')}
      </Text>
    </>
  );
}
