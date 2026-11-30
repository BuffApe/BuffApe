// Moving around People: where each screen lives, and how a record opens from the other screen.
import { useNavigate } from '@tanstack/react-router';

export const ACCOUNTS_PATH = '/people/accounts';
export const PROFILES_PATH = '/people/profiles';

/** Search parameters without the empty ones, so `?q=` never shows in the address. */
export function params(values: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
}

/** Open a record on a People screen: `open(PROFILES_PATH, { profile: id })`. */
export function useOpen() {
  const navigate = useNavigate();
  return (to: string, search: Record<string, string>) => void navigate({ to, search } as never);
}
