import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

export const Affiliate = defineEntity({
  name: 'AffiliatesAffiliate',
  tableName: 'affiliates_affiliates',
  properties: {
    id: primaryId(),
    accountId: p.uuid().nullable().index(),
    email: p.text().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    closedAt: p.datetime().nullable(),
  },
});
markSensitive('AffiliatesAffiliate', { email: 'contact' });

export const Link = defineEntity({
  name: 'AffiliatesLink',
  tableName: 'affiliates_links',
  properties: {
    id: primaryId(),
    affiliateId: p.uuid().index(),
    code: p.text().unique(),
    placement: p.text(),
    clicks: p.integer().default(0),
  },
});

export const Terms = defineEntity({
  name: 'AffiliatesTerms',
  tableName: 'affiliates_terms',
  properties: {
    id: primaryId(),
    rates: p.json<Record<string, number>>(),
    durationMonths: p.integer(),
    publishedAt: p.datetime().onCreate(() => new Date()),
  },
});

export const Seller = defineEntity({
  name: 'AffiliatesSeller',
  tableName: 'affiliates_sellers',
  properties: {
    id: primaryId(),
    accountId: p.uuid().unique(),
    affiliateId: p.uuid().nullable().index(),
    linkId: p.uuid().nullable(),
    since: p.datetime(),
    until: p.datetime(),
    rates: p.json<Record<string, number>>(),
  },
});

export const Ledger = defineEntity({
  name: 'AffiliatesLedger',
  tableName: 'affiliates_ledger',
  properties: {
    id: primaryId(),
    eventId: p.uuid().unique(),
    lineId: p.uuid().index(),
    accountId: p.uuid().nullable().index(),
    affiliateId: p.uuid().nullable().index(),
    lineType: p.text(),
    currency: p.text(),
    kind: p.text(),
    net: p.integer(),
    amount: p.integer(),
    rate: p.integer(),
    at: p.datetime(),
  },
  indexes: [
    {
      name: 'affiliates_ledger_paid_unique',
      expression:
        "create unique index affiliates_ledger_paid_unique on affiliates_ledger (line_id) where kind = 'paid'",
    },
  ],
});

export const Payout = defineEntity({
  name: 'AffiliatesPayout',
  tableName: 'affiliates_payouts',
  properties: {
    id: primaryId(),
    affiliateId: p.uuid().nullable().index(),
    month: p.text(),
    currency: p.text(),
    amount: p.integer(),
    approvedAt: p.datetime().onCreate(() => new Date()),
  },
  uniques: [{ properties: ['affiliateId', 'month', 'currency'] }],
});

export const entities = [Affiliate, Link, Terms, Seller, Ledger, Payout];
