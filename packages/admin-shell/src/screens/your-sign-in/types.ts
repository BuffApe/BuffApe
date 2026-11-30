// What "Your sign-in" shows: the signed-in operator's own passkeys and two-step sign-in. The
// container gives these from the identity routes when it is wired; a scene makes them up.

/** A passkey the operator added. Only its name and dates are shown; the key never leaves the device. */
export interface Passkey {
  id: string;
  /** What the operator called it: "Work laptop". */
  name: string;
  createdAt: string;
  /** Null until it has signed in once. */
  lastUsedAt: string | null;
}

/** `signIn.operators.passkeys` in `buffcore.config.ts`. */
export type PasskeyPolicy = 'offer' | 'require';
