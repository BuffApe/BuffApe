// Sign-in with an error, for the prototype's scenes: the wired sign-in passes the error in words
// (`errorText`), so the scene names it and this says it in the scene's language.

import { SignInView, type SignInViewProps } from '@buffcore/app-shell';
import { useT } from '@buffcore/i18n/react';

const SAY = { wrong: 'shell.signIn.wrong', offline: 'shell.offline' } as const;

export function SignInSaying({ say, ...view }: SignInViewProps & { say: keyof typeof SAY }) {
  const t = useT();
  return <SignInView {...view} error={t(SAY[say])} />;
}
