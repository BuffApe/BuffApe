import type { Ctx } from '@buffcore/server';
import { featureConfig } from '../shared/feature-config.ts';

/** A kind of consent the product asks for, e.g. a parent's consent for a child's profile. */
export interface ConsentKind {
  /** What it is given for: the account, or one of its profiles. */
  about: 'account' | 'profile';
  /** Its name, a key in the product's catalog: people read it in their language. */
  label: string;
  /** Keeps a profile out of devices and live sessions until a valid record exists. */
  required?: boolean;
  /** The key of the legal text (a `legal` content item) the person reads. */
  text: string;
  /** The verification methods it accepts, by key; `test` is BuffCore's (never in production). */
  methods: readonly string[];
}

/**
 * A verification method: checks the person giving consent (e.g. a card check) and answers a
 * reference to its evidence, never card data.
 */
export type ConsentMethod = (
  ctx: Ctx,
  input: { accountId: string; profileId: string | null; kind: string; proof: unknown },
) => Promise<{ ok: true; reference: string } | { ok: false; reason: string }>;

/** What a product sets about consent: `buffcoreModules(product, { consent })`. */
export interface ConsentConfig {
  kinds: Readonly<Record<string, ConsentKind>>;
  methods: Readonly<Record<string, ConsentMethod>>;
}

/** BuffCore's method for development and tests: it passes there and is refused in production. */
export const TEST_METHOD = 'test';

/** The method of a record a product's seed wrote (`seedConsent`): nobody gives one. */
export const SEED_METHOD = 'seed';

/** Refuse a configuration whose kinds name methods that don't exist, before anyone consents. */
export function checkConsentConfig(config: ConsentConfig): void {
  for (const own of [TEST_METHOD, SEED_METHOD]) {
    if (Object.hasOwn(config.methods, own)) {
      throw new Error(`The consent method "${own}" is BuffCore's: name yours differently`);
    }
  }
  for (const [key, kind] of Object.entries(config.kinds)) {
    if (!kind.methods.length) throw new Error(`Consent kind "${key}" accepts no method`);
    for (const method of kind.methods) {
      if (method !== TEST_METHOD && !Object.hasOwn(config.methods, method)) {
        throw new Error(`Consent kind "${key}" accepts "${method}", which isn't in methods`);
      }
    }
  }
}

const config = featureConfig<ConsentConfig>('consent');
export const setConsentConfig = config.set;
/** The product's consent configuration; throws when the `consent` feature is off. */
export const consentConfig = config.get;
