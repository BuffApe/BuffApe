/** How members and operators sign in (`signIn` in `buffcore.config.ts`). */

/** Ways members sign in with their email. Apple and Google are the Owner's, in Admin › Services (E2). */
export const SIGN_IN_METHODS = ['password', 'email-code', 'github'] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];

/**
 * How long a session lasts: until the person signs out (renewed while it's used), or a fixed
 * time from sign-in.
 */
export type SessionLength = 'until-sign-out' | { hours: number } | { days: number };

/**
 * A new password found in known leaks: `refuse` it (the screen says so as it's typed, and the
 * server refuses it), `warn` (the screen says so; it's taken), or `off` (no check at all).
 */
export const LEAKED_PASSWORDS = ['refuse', 'warn', 'off'] as const;
export type LeakedPasswords = (typeof LEAKED_PASSWORDS)[number];

/** Operators' passkeys in the console: beside the password, or in its place (`SignInConfig`). */
export const OPERATOR_PASSKEYS = ['offer', 'require'] as const;
export type OperatorPasskeys = (typeof OPERATOR_PASSKEYS)[number];

/** Members' passkeys: none, or beside their other ways in (`SignInConfig`). */
export const MEMBER_PASSKEYS = ['off', 'offer'] as const;
export type MemberPasskeys = (typeof MEMBER_PASSKEYS)[number];

/** A member's password sign-in from a device not seen before: given, or confirmed once first. */
export const NEW_DEVICE = ['off', 'confirm'] as const;
export type NewDevice = (typeof NEW_DEVICE)[number];

export interface SignInConfig {
  /**
   * Default `['password']`. `email-code`: a 6-digit code by email, instead of the password. With
   * `email-code`, sign-up may leave the password out (the code confirms the address); with
   * `email-code` alone it always does. `github`: Sign in with GitHub, once the Owner sets it up in
   * Admin › Services (an outside provider, whose token the product's server code may use:
   * IDENTITY_ACCESS.md).
   */
  methods?: readonly SignInMethod[];
  /** Default: members stay signed in until they sign out; operators for 12 hours. */
  sessions?: { members?: SessionLength; operators?: SessionLength };
  /** Default `'refuse'`. For members and operators alike, on sign-up, a reset and a change. */
  leakedPasswords?: LeakedPasswords;
  /** Operators' own sign-in. */
  operators?: {
    /**
     * Passkeys in the console. `offer` (the default): beside the password. `require`: the passkey
     * only, once an operator has one; one with none signs in with password and two-step sign-in,
     * then adds one before the console opens.
     */
    passkeys?: OperatorPasskeys;
  };
  /** Members' own sign-in. */
  members?: {
    /**
     * Passkeys in the app. `off` (the default): none. `offer`: a member adds one while signed in
     * and signs in with it, beside every other way in; never in their place.
     */
    passkeys?: MemberPasskeys;
  };
  /**
   * Members only. `off` (the default): a right password signs in. `confirm`: a password sign-in
   * from a device not seen before waits until the member confirms it once, with a passkey or an
   * emailed code; an emailed-code or passkey sign-in confirms its own device.
   */
  newDevice?: NewDevice;
}

/** The sign-in settings, with BuffCore's defaults filled in. */
export function signInSettings(config: { signIn?: SignInConfig | undefined }) {
  return {
    methods: config.signIn?.methods ?? (['password'] as const),
    sessions: {
      members: config.signIn?.sessions?.members ?? 'until-sign-out',
      operators: config.signIn?.sessions?.operators ?? { hours: 12 },
    } satisfies Record<'members' | 'operators', SessionLength>,
    leakedPasswords: config.signIn?.leakedPasswords ?? 'refuse',
    operators: { passkeys: config.signIn?.operators?.passkeys ?? ('offer' as OperatorPasskeys) },
    members: { passkeys: config.signIn?.members?.passkeys ?? ('off' as MemberPasskeys) },
    newDevice: config.signIn?.newDevice ?? ('off' as NewDevice),
  };
}

/** A session length in hours; `null` for "until sign-out". */
export function sessionHours(length: SessionLength): number | null {
  if (length === 'until-sign-out') return null;
  return 'days' in length ? length.days * 24 : length.hours;
}

/** What is wrong with the sign-in settings, if anything. */
export function signInProblems(config: { signIn?: SignInConfig | undefined }): string[] {
  const problems: string[] = [];
  const signIn = signInSettings(config);
  for (const method of signIn.methods) {
    if (!SIGN_IN_METHODS.includes(method)) problems.push(`unknown sign-in method "${method}"`);
  }
  if (!LEAKED_PASSWORDS.includes(signIn.leakedPasswords)) {
    problems.push(
      `unknown signIn.leakedPasswords "${signIn.leakedPasswords}": refuse, warn or off`,
    );
  }
  if (!OPERATOR_PASSKEYS.includes(signIn.operators.passkeys)) {
    problems.push(
      `unknown signIn.operators.passkeys "${signIn.operators.passkeys}": offer or require`,
    );
  }
  if (!MEMBER_PASSKEYS.includes(signIn.members.passkeys)) {
    problems.push(`unknown signIn.members.passkeys "${signIn.members.passkeys}": off or offer`);
  }
  if (!NEW_DEVICE.includes(signIn.newDevice)) {
    problems.push(`unknown signIn.newDevice "${signIn.newDevice}": off or confirm`);
  }
  if (signIn.methods.length === 0) problems.push('list at least one sign-in method');
  for (const [kind, length] of Object.entries(signIn.sessions)) {
    const hours = sessionHours(length);
    if (hours !== null && !(hours > 0)) problems.push(`${kind} sessions need a length above zero`);
  }
  return problems;
}
