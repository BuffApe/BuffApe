import { z } from 'zod';
import { cursorQuery, page, zId, zLocale } from '../common.ts';
import { route } from '../route.ts';
import { zKey } from './content-schemas.ts';

// Consent (the `consent` feature, PRIVACY_SECURITY.md): the product's kinds, legal texts in the
// languages that have them, and the records members give and withdraw.

/** The content of a `legal` item (consent wording, a privacy notice, terms), in one language. */
export const LegalContent = z.object({
  title: z.string().trim().min(1).max(200),
  /** Plain text; a blank line separates paragraphs. */
  body: z.string().trim().min(1).max(100_000),
});
export type LegalContent = z.infer<typeof LegalContent>;

/** A legal text as a reader sees it: the live version in one language, and every language live. */
export const LegalText = LegalContent.extend({
  key: z.string(),
  locale: z.string(),
  versionNo: z.number().int(),
  locales: z.array(z.string()),
});
export type LegalText = z.infer<typeof LegalText>;

/** A kind of consent as the product configured it. */
export const ConsentKind = z.object({
  key: z.string(),
  /** Its name in the reader's language (the product's catalog). */
  label: z.string(),
  about: z.enum(['account', 'profile']),
  required: z.boolean(),
  /** The key of its legal text: read it with `GET /v1/legal/:key`. */
  text: z.string(),
  methods: z.array(z.string()),
});
export type ConsentKind = z.infer<typeof ConsentKind>;

/** A consent record: legal evidence, changed only by its withdrawal. */
export const Consent = z.object({
  id: zId,
  accountId: zId,
  /** Set when the kind is about a profile. */
  profileId: zId.nullable(),
  kind: z.string(),
  method: z.string(),
  /** The method's reference to its evidence (never card data). */
  reference: z.string(),
  /** The exact version of the legal text the person read, and its language. */
  text: z.object({ versionId: zId, versionNo: z.number().int(), locale: z.string() }),
  givenBy: zId,
  givenAt: z.iso.datetime(),
  withdrawnAt: z.iso.datetime().nullable(),
  withdrawnBy: zId.nullable(),
});
export type Consent = z.infer<typeof Consent>;

const accountParams = z.object({ accountId: zId });
const listQuery = cursorQuery.extend({ cursor: zId.optional() });

export const readLegalText = route({
  method: 'GET',
  path: '/v1/legal/:key',
  params: z.object({ key: zKey }),
  query: z.object({ locale: zLocale.optional() }),
  response: LegalText,
  access: 'public',
  name: 'read_legal_text',
  description:
    "A legal text's live version in the asked language (the reader's by default), or the nearest one that has it; `locale` says which, and `locales` lists every language that has it. Consent is given against this locale and versionNo. Public.",
  closedBecause: "Consent is a person's",
});

export const listConsentKinds = route({
  method: 'GET',
  path: '/v1/consent/kinds',
  person: true,
  response: z.object({ kinds: z.array(ConsentKind) }),
  name: 'list_kinds',
  description:
    "The product's consent kinds: its name in the reader's language, what each is about, whether it is required, its legal text and the verification methods it accepts.",
  closedBecause: "Consent is a person's",
});

export const giveConsent = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/consents',
  params: accountParams,
  body: z.object({
    kind: z.string().min(1).max(60),
    /** Required when the kind is about a profile; refused when it is about the account. */
    profileId: zId.optional(),
    method: z.string().min(1).max(60),
    /** The text read: its language and version, as `GET /v1/legal/:key` gave them. */
    text: z.object({ locale: zLocale, versionNo: z.number().int().min(1) }),
    /** What the method checks (e.g. a payment provider's reference). Never stored. */
    proof: z.unknown().optional(),
  }),
  response: Consent,
  name: 'give_consent',
  description:
    "Give consent for one of the signed-in member's accounts, or one of its profiles. Refused unless the text read is the live version in a language that has it, the kind accepts the method and the method verifies. A receipt is emailed in the language read.",
  closedBecause: "Consent is a person's",
});

export const listConsents = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/consents',
  params: accountParams,
  query: listQuery,
  response: page(Consent).extend({
    /** The account's members the records name (who gave or withdrew), by user ID. */
    names: z.record(z.string(), z.string()),
  }),
  name: 'list_account_consents',
  description:
    "The consent records of one of the signed-in member's accounts, withdrawn ones included, newest first, with the names of the members who gave or withdrew them.",
  closedBecause: "Consent is a person's",
});

export const withdrawConsent = route({
  method: 'POST',
  path: '/v1/consents/:consentId/withdraw',
  person: true,
  params: z.object({ consentId: zId }),
  response: Consent,
  name: 'withdraw_consent',
  description:
    "Withdraw a consent given in one of the signed-in member's accounts. It stops counting at once; the product decides what follows (e.g. deletion).",
  closedBecause: "Consent is a person's",
});

export const adminListConsents = route({
  method: 'GET',
  path: '/v1/admin/accounts/:accountId/consents',
  params: accountParams,
  query: listQuery,
  response: page(Consent),
  roles: ['owner'],
  name: 'list_consents',
  description: "An account's consent records, withdrawn ones included, newest first.",
  closedBecause: "An operator's console action",
});
