import { describe, expect, it } from 'vitest';
import { isTimeZone, QuietHours, updateNotificationSettings } from './notifications.ts';

describe('notification settings', () => {
  it('knows a time zone from a made-up one', () => {
    expect(isTimeZone('America/New_York')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
  });

  it('takes quiet hours as times of day on a 24-hour clock, in a known time zone', () => {
    const body = updateNotificationSettings.body;
    const quietHours = { from: '21:30', to: '07:00', timeZone: 'Europe/Madrid' };
    expect(body.parse({ off: { 'notes.ready': ['email'] }, quietHours })).toEqual({
      off: { 'notes.ready': ['email'] },
      quietHours,
    });
    expect(body.safeParse({ off: {}, quietHours: { ...quietHours, from: '24:00' } }).success).toBe(
      false,
    );
    expect(
      body.safeParse({ off: {}, quietHours: { ...quietHours, timeZone: 'Nowhere' } }).success,
    ).toBe(false);
    expect(body.safeParse({ off: { 'notes.ready': ['fax'] }, quietHours: null }).success).toBe(
      false,
    );
    expect(QuietHours.safeParse({ from: '7:00', to: '09:00', timeZone: 'UTC' }).success).toBe(
      false,
    );
  });
});
