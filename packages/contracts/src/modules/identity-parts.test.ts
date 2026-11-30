import { describe, expect, it } from 'vitest';
import { OfferPartInput, PartOffer, PartOfferSummary } from './identity-parts.ts';

describe('offering a part', () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const offer = (expiresAt: string, email = 'person@example.test') =>
    OfferPartInput.safeParse({ email, expiresAt });

  it('works for at most 30 days, and never from the past', () => {
    expect(offer(inDays(7)).success).toBe(true);
    expect(offer(inDays(29.9)).success).toBe(true);
    expect(offer(inDays(30.1)).success).toBe(false);
    expect(offer(inDays(-1)).success).toBe(false);
  });

  it('needs an email address', () => {
    expect(offer(inDays(7), 'not an address').success).toBe(false);
  });

  it('never carries a token, and its summary drops the email', () => {
    expect(Object.keys(PartOffer.shape)).not.toContain('token');
    expect(Object.keys(PartOfferSummary.shape)).not.toContain('email');
  });
});
