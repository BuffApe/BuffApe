import { describe, expect, it } from 'vitest';
import { canOfferPasskey, isIpAddress } from './passkey-host.ts';

describe('passkeys and the page address', () => {
  it.each(['127.0.0.1', '192.0.2.10', '[::1]', '[2001:db8::1]', '::1'])(
    '%s is an IP address',
    (host) => expect(isIpAddress(host)).toBe(true),
  );
  it.each(['localhost', 'admin.example.com', 'app.localhost', '127.0.0.1.example.com', ''])(
    '%s is not',
    (host) => expect(isIpAddress(host)).toBe(false),
  );
  it('offers a passkey on a name, never on an IP number, except where one is required', () => {
    expect(canOfferPasskey('offer', 'localhost')).toBe(true);
    expect(canOfferPasskey('offer', 'admin.example.com')).toBe(true);
    expect(canOfferPasskey('offer', '127.0.0.1')).toBe(false);
    expect(canOfferPasskey('off', '[::1]')).toBe(false);
    expect(canOfferPasskey('require', '127.0.0.1')).toBe(true);
  });
  it('reads the page address by default (jsdom is at localhost)', () => {
    expect(canOfferPasskey('offer')).toBe(true);
  });
});
