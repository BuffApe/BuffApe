import { defineProduct, FEATURES } from '@buffcore/config';
import { describe, expect, it } from 'vitest';
import { buffcoreModules } from '../index.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { MAILBOX_REASONS, mailboxReasonKey } from './refusal.ts';

const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const product = (features: string[]) =>
  defineProduct({
    name: 'live',
    buffcore: '0.8.0',
    platforms: ['web'],
    locales: ['en', 'es'],
    features: features as never,
  });

describe('the words and the feature', () => {
  it('row 35: English and Spanish are in step, each reason has a sentence, no angle brackets', () => {
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
    for (const reason of MAILBOX_REASONS) {
      const key = mailboxReasonKey(reason);
      expect([key, typeof (en as Record<string, string>)[key]]).toEqual([key, 'string']);
      expect([key, typeof (es as Record<string, string>)[key]]).toEqual([key, 'string']);
    }
    for (const [key, text] of Object.entries(en)) {
      const spanish = (es as Record<string, string>)[key] ?? '';
      expect([key, /[<>]/.test(text) || /[<>]/.test(spanish)]).toEqual([key, false]);
      expect([key, holes(spanish)]).toEqual([key, holes(text)]);
    }
    // a reason's sentence names no host and no address
    for (const reason of MAILBOX_REASONS)
      expect(holes((en as Record<string, string>)[mailboxReasonKey(reason)] ?? '')).toEqual([]);
  });

  it('row 36: the module is off until the feature is on and declares the core dependency', () => {
    expect(buffcoreModules(product([])).map((m) => m.key)).not.toContain('mailboxes');
    const on = buffcoreModules(product(['mailboxes']));
    expect(on.map((m) => m.key)).toContain('mailboxes');
    expect(FEATURES.mailboxes.requires).toEqual(['notifications']);
    expect(on.find((m) => m.key === 'mailboxes')?.requires?.modules).toContain('notifications');
    expect(on.find((m) => m.key === 'mailboxes')?.routes ?? []).toEqual([]);
  });
});
