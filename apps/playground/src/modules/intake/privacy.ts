import { onDeleteAccount, onExportAccount } from '@buffcore/modules/privacy';
import { IntakeAnswer } from './entity.ts';

export const privacy = [
  onExportAccount.add(async (ctx, { accountId }) => ({
    json: { 'intake/answers.json': await ctx.em.find(IntakeAnswer, { accountId }) },
  })),
  onDeleteAccount.add(async (ctx, { accountId }) => {
    await ctx.em.nativeDelete(IntakeAnswer, { accountId });
    return {};
  }),
];
