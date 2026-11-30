import { redact } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import './entities.ts';

describe('notification marks', () => {
  // Marks redact by property name everywhere, so a common key marked here would hide every
  // product's `title`, `body` or `data` in logs and stored AI inputs.
  it('hide the message, under names nothing else uses', () => {
    const message = { inAppTitle: 'Plan', inAppBody: 'Ready', renderData: { title: 'Plan' } };
    expect(redact(message)).toEqual({
      inAppTitle: '[redacted]',
      inAppBody: '[redacted]',
      renderData: '[redacted]',
    });
    const ordinary = { title: 'Plan', body: 'Ready', data: { n: 1 } };
    expect(redact(ordinary)).toEqual(ordinary);
  });
});
