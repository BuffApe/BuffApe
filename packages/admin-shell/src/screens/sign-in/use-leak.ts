// The console's copy of app-shell's `password/use-leak.ts` (the two shells share no code).
// shortcut: two copies of one hook; move it to @buffcore/sdk/react when a third screen needs it.
import { PASSWORD_MIN_LENGTH, type SignInOptions } from '@buffcore/contracts/identity';
import { type Client, isPasswordLeaked } from '@buffcore/sdk';
import { useEffect, useState } from 'react';

/** How long typing pauses before a new password is checked. */
export const LEAK_PAUSE_MS = 400;

/**
 * Whether the new password typed has shown up in known leaks, as the product's mode says
 * (`getSignInOptions().leakedPasswords`; unknown while it loads, so nothing is checked). Once the
 * password is the shortest length and typing pauses, `isPasswordLeaked` sends only its hash's
 * first 5 characters. An answer counts only for the password it was asked about: any edit clears
 * it until the next one.
 */
export function usePasswordLeak(
  client: Client,
  mode: SignInOptions['leakedPasswords'] | undefined,
  password: string,
): 'refuse' | 'warn' | undefined {
  const [leaked, setLeaked] = useState<string>();
  const on = mode === 'refuse' || mode === 'warn';
  useEffect(() => {
    if (!on || password.length < PASSWORD_MIN_LENGTH) return;
    let current = true;
    const timer = setTimeout(() => {
      void isPasswordLeaked(client, password).then((found) => {
        if (current && found) setLeaked(password);
      });
    }, LEAK_PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, on, password]);
  return (mode === 'refuse' || mode === 'warn') && password && leaked === password
    ? mode
    : undefined;
}
