import { signInSettings } from '@buffcore/config';
import {
  addOperator,
  createInviteCode,
  finishProviderSignIn,
  getAccount,
  getMe,
  getMemberSignIn,
  getPasswordLeaks,
  getSignInOptions,
  getYourSignIn,
  listOperators,
  removeMemberDevice,
  removeMemberPasskey,
  removeYourPasskey,
  resendEmailCheck,
  resetOperatorSignIn,
  searchAccounts,
  signUp,
  updateMe,
  updateOperator,
} from '@buffcore/contracts/identity';
import { handle } from '@buffcore/server';
import { describeResend, resendCheck } from './email-check.ts';
import { createInvite } from './invites.ts';
import { pwnedRange } from './leaked-passwords.ts';
import {
  memberSignIn,
  removeMemberDevice as removeMemberDeviceOf,
  removeMemberPasskey as removeMemberPasskeyOf,
} from './member-sign-in.ts';
import * as people from './people.ts';
import { finishSignIn } from './provider-sign-in.ts';
import * as identity from './service.ts';
import { signInOptions } from './sign-in-options.ts';
import { signUp as signUpWith } from './sign-up.ts';
import * as passkeys from './your-sign-in.ts';

export const routes = [
  handle(signUp, async ({ body }, ctx) => ({ ok: true, next: await signUpWith(ctx, body) })),
  handle(getSignInOptions, async (_req, ctx) => signInOptions(ctx.app)),
  // Only a hash's first 5 characters arrive; with the mode `off`, nothing goes out.
  handle(getPasswordLeaks, async ({ params }, ctx) => ({
    suffixes:
      signInSettings(ctx.app.product).leakedPasswords === 'off'
        ? []
        : await pwnedRange(ctx.app, params.prefix.toUpperCase()),
  })),
  handle(finishProviderSignIn, async ({ body }, ctx) =>
    finishSignIn(ctx.app, body.code, body.verifier),
  ),
  handle(getMe, async ({ query }, ctx) =>
    identity.getMe(
      ctx,
      query.partType && query.partId ? { type: query.partType, id: query.partId } : undefined,
    ),
  ),
  handle(updateMe, async ({ body }, ctx) => {
    await identity.updateMe(ctx, body);
    return { ok: true };
  }),
  handle(listOperators, async (_req, ctx) => ({
    ...(await identity.listOperators(ctx)),
    availableRoles: identity.availableRoles(ctx),
  })),
  handle(getYourSignIn, async (_req, ctx) => passkeys.yourSignIn(ctx)),
  handle(removeYourPasskey, async ({ params }, ctx) => {
    await passkeys.removeYourPasskey(ctx, params.passkeyId);
    return { ok: true };
  }),
  handle(getMemberSignIn, async (_req, ctx) => memberSignIn(ctx)),
  handle(removeMemberPasskey, async ({ params }, ctx) => {
    await removeMemberPasskeyOf(ctx, params.passkeyId);
    return { ok: true };
  }),
  handle(removeMemberDevice, async ({ params }, ctx) => {
    await removeMemberDeviceOf(ctx, params.deviceId);
    return { ok: true };
  }),
  handle(resetOperatorSignIn, async ({ params }, ctx) => {
    await passkeys.resetSignIn(ctx, params.operatorId);
    return { ok: true };
  }),
  handle(addOperator, async ({ body }, ctx) => {
    await identity.addOperator(ctx, body.email, body.roles);
    return { ok: true };
  }),
  handle(updateOperator, async ({ params, body }, ctx) => {
    await identity.updateOperator(ctx, params.userId, body);
    return { ok: true };
  }),
  handle(createInviteCode, async ({ body }, ctx) =>
    createInvite(ctx, body.uses, body.expiresInDays),
  ),
  handle(searchAccounts, async ({ query }, ctx) => people.searchAccounts(ctx, query)),
  handle(getAccount, async ({ params }, ctx) => people.getAccount(ctx, params.accountId)),
  handle(
    resendEmailCheck,
    async ({ params }, ctx) => {
      await resendCheck(ctx, params.accountId, params.userId);
      return { ok: true };
    },
    { describe: describeResend },
  ),
];
