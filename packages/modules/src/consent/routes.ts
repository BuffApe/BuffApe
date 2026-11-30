import {
  adminListConsents,
  giveConsent,
  listConsentKinds,
  listConsents,
  readLegalText,
  withdrawConsent,
} from '@buffcore/contracts/consent';
import { handle } from '@buffcore/server';
import { consentConfig } from './config.ts';
import * as give from './give.ts';
import { readLegal } from './legal.ts';
import * as records from './records.ts';

export const routes = [
  handle(readLegalText, ({ params, query }, ctx) =>
    readLegal(ctx, params.key, query.locale ?? ctx.locale),
  ),
  handle(listConsentKinds, async (_req, ctx) => ({
    kinds: Object.entries(consentConfig(ctx.app).kinds).map(([key, k]) => ({
      key,
      label: ctx.t(k.label),
      about: k.about,
      required: k.required ?? false,
      text: k.text,
      methods: [...k.methods],
    })),
  })),
  handle(giveConsent, ({ params, body }, ctx) => give.giveConsent(ctx, params.accountId, body)),
  handle(listConsents, ({ params, query }, ctx) =>
    records.listForMember(ctx, params.accountId, query),
  ),
  handle(withdrawConsent, ({ params }, ctx) => records.withdraw(ctx, params.consentId)),
  handle(adminListConsents, ({ params, query }, ctx) =>
    records.listRecords(ctx, params.accountId, query),
  ),
];
