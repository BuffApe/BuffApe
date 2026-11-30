import { describe, expect, it } from 'vitest';
import { getPin, leaveDevice, openGate, setPin } from './devices.ts';

describe('the profile gate', () => {
  it('takes a PIN of digits only, bounded, whatever the product’s length', () => {
    for (const { body } of [setPin, openGate, leaveDevice]) {
      expect(body.parse({ pin: '0042' })).toEqual({ pin: '0042' });
      expect(body.safeParse({ pin: '123456789012' }).success).toBe(true);
      for (const pin of ['', '12 34', '12a4', '１２３４', ' 1234', '1234567890123', 1234])
        expect(body.safeParse({ pin }).success).toBe(false);
    }
  });

  it('opens and leaves only from a device, never replaying an answer that hangs on the PIN', () => {
    for (const r of [openGate, leaveDevice]) {
      expect(r.actors).toEqual(['device', 'profile']);
      expect(r.noReplay).toBe(true);
    }
    // Setting the PIN, and asking whether there is one, are the member's.
    for (const r of [getPin, setPin]) expect(r).not.toHaveProperty('actors');
  });
});
