import { describe, expect, it } from 'vitest';
import { checkInput, matches } from './call.ts';

const refused = (text: string, forbidden: string[]) => {
  try {
    checkInput({ note: [text] }, forbidden);
    return false;
  } catch {
    return true;
  }
};

describe('checkInput', () => {
  it('refuses a forbidden value as a whole word, in any case, anywhere in the input', () => {
    expect(refused('Sam tried it', ['Sam'])).toBe(true);
    expect(refused("that is sam's answer", ['Sam'])).toBe(true);
    expect(refused('Ask Ana Lucía.', ['Ana Lucía'])).toBe(true);
    expect(refused('José, try again', ['José'])).toBe(true);
  });

  it('lets a forbidden value through inside another word', () => {
    expect(refused('they are the same', ['Sam'])).toBe(false);
    expect(refused('a banana', ['Ana'])).toBe(false);
    expect(refused('Josefina', ['Jose'])).toBe(false);
    expect(refused('anything', ['', ' '])).toBe(false);
  });

  it('reads a forbidden value literally', () => {
    expect(refused('a+b', ['a+b'])).toBe(true);
    expect(refused('aab', ['a+b'])).toBe(false);
  });

  it.each([
    'mail jane@example.com',
    '301-555-0123',
    '(301) 555-0123',
    '301.555.0123',
    '3015550123',
    '+1 301 555 0123',
    '+1 (301) 555-0123',
    '1-301-555-0123',
    '+44 20 7946 0958',
    'call 301 555 0142 after school',
    'My mom’s number is (301) 555-0123.',
    'ring +44 20 7946 0958 at 10:30',
    '45 - 12 - 8, then call 301-555-0123',
    '301-555-0123 - after 5',
    'item 01928c6e-1234-7567-8901-234567890123 for 301 555 0142',
    '123 456 7890',
  ])('refuses contact details: %s', (text) => {
    expect(refused(text, [])).toBe(true);
  });

  it.each([
    '2.5 - 1.25',
    '12.5 - 3.75',
    '1000 - 250',
    '45 - 12 - 8',
    'What is 12.75 - 3.25 - 1.50 - 0.75?',
    '(12.75 - 3.25) - (1.5 - 0.75) = 8.25',
    'Subtract 2.5 - 1.25 to find the difference.',
    '1000000 - 250000 - 125000 - 62500',
    '999999 - 123456 - 654321 = 221222',
    '1,000,000 - 999,999',
    '1000-250',
    '2026-10-13',
    '10:30',
    '2026-10-13 10:30',
    '3.25\n1.50\n2.75\n0.25',
    '123 456 789',
    'report 01928c6e-0000-7000-8000-000000000001',
  ])('lets arithmetic, dates, times and record IDs through: %s', (text) => {
    expect(refused(text, [])).toBe(false);
  });
});

describe('matches (a fixture’s when)', () => {
  it('matches a string loosely: any case, no punctuation, spaces collapsed', () => {
    expect(matches({ said: 'less than one half' }, { said: 'Less than one half.' })).toBe(true);
    expect(matches({ said: 'um less than one half' }, { said: ' Um,  less than one half!' })).toBe(
      true,
    );
    expect(matches({ said: 'less than one half' }, { said: 'less than one third' })).toBe(false);
  });

  it('matches everything else exactly', () => {
    expect(matches(undefined, { said: 'anything' })).toBe(true);
    expect(matches({ week: 1 }, { week: 1 })).toBe(true);
    expect(matches({ week: 1 }, { week: '1' })).toBe(false);
    expect(matches({ said: '1' }, { said: 1 })).toBe(false);
    expect(matches({ turn: { said: 'One half' } }, { turn: { said: 'one half' } })).toBe(false);
    expect(matches({ said: 'one half' }, {})).toBe(false);
  });
});
