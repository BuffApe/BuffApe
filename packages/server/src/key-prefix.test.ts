// The key prefix an app takes when it passes none: per database outside production, so checkouts
// sharing a Redis never share keys or jobs, and today's prefix on the default database.
import { describe, expect, it } from 'vitest';
import { defaultKeyPrefix } from './key-prefix.ts';

const dev = (url: string) =>
  defaultKeyPrefix('playground', { DATABASE_URL: url, APE_ENV: 'development' });

describe('defaultKeyPrefix', () => {
  it('keeps <product>: on the default database, the one named like its user', () => {
    expect(dev('postgres://buffcore:secret@localhost:4332/buffcore')).toBe('playground:');
    expect(dev('postgres://buffcore@localhost:4332')).toBe('playground:');
  });

  it('adds the database on any other, so its queue is its own', () => {
    expect(dev('postgres://buffcore:secret@localhost:4332/buffcore_polish')).toBe(
      'playground:buffcore_polish:',
    );
    expect(dev('postgres://buffcore:secret@localhost:4332/buffcore_gate_scratch')).not.toBe(
      dev('postgres://buffcore:secret@localhost:4332/buffcore_polish'),
    );
  });

  it('keeps <product>: in production, whatever the database', () => {
    expect(
      defaultKeyPrefix('acme', {
        DATABASE_URL: 'postgres://app:secret@db.internal:5432/acme_prod',
        APE_ENV: 'production',
      }),
    ).toBe('acme:');
  });
});
