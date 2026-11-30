import { z } from 'zod';
import { ok, zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * Operators' passkeys (W17): the signed-in operator's own sign-in ("Your sign-in") and an Owner's
 * reset. Adding a passkey and signing in with one use the sign-in library's own endpoints under
 * `/v1/auth/passkey/*`.
 */

/** A passkey an operator added: its name and dates only; the key never leaves their device. */
export const OperatorPasskey = z.object({
  id: z.string(),
  name: z.string().min(1).max(60),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type OperatorPasskey = z.infer<typeof OperatorPasskey>;

/** The signed-in operator's own sign-in ("Your sign-in"). */
export const YourSignIn = z.object({
  /** `signIn.operators.passkeys` in `buffcore.config.ts` (`OPERATOR_PASSKEYS`). */
  policy: z.enum(['offer', 'require']),
  twoFactor: z.object({ enabled: z.boolean(), backupCodesLeft: z.number().int().min(0) }),
  /** Oldest first. */
  passkeys: z.array(OperatorPasskey),
});
export type YourSignIn = z.infer<typeof YourSignIn>;

export const getYourSignIn = route({
  method: 'GET',
  path: '/v1/admin/me/sign-in',
  person: true,
  response: YourSignIn,
  name: 'get_your_sign_in',
  description:
    "The signed-in operator's own two-step sign-in and passkeys, also while they still need to add a passkey.",
  closedBecause: "An operator's console action",
});

export const removeYourPasskey = route({
  method: 'DELETE',
  path: '/v1/admin/me/passkeys/:passkeyId',
  person: true,
  params: z.object({ passkeyId: z.string().min(1) }),
  response: ok,
  name: 'remove_your_passkey',
  description:
    "Remove one of the signed-in operator's passkeys. Refused (last_passkey) for their last one while passkeys are required.",
  closedBecause: "An operator's console action",
});

export const resetOperatorSignIn = route({
  method: 'POST',
  path: '/v1/admin/operators/:operatorId/reset-sign-in',
  params: z.object({ operatorId: zId }),
  response: ok,
  roles: ['owner'],
  name: 'reset_operator_sign_in',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "While passkeys are required: remove another operator's passkeys and two-step sign-in and end their sessions; they set both up again at their next sign-in. Refused (own_sign_in) for oneself.",
  closedBecause: "An operator's console action",
});
