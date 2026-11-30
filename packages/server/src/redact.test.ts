import { describe, expect, it } from 'vitest';
import { redactText } from './redact.ts';

describe('redactText', () => {
  it("drops Postgres's detail from a database error, which can quote a whole row", () => {
    const message = [
      'insert into "notes" ("body") values ($1) - new row for relation "notes" violates check constraint',
      ' - detail: Failing row contains (01928c6e-0000-7000-8000-000000000001, I feel sad at home,',
      'and my teacher said…).',
      '    at PostgreSqlExceptionConverter.convertException (file.js:6:16)',
    ].join('\n');
    const out = redactText(message);
    expect(out).not.toMatch(/sad at home|my teacher/);
    expect(out).toContain('violates check constraint');
    expect(out).toContain(' - detail: [redacted]');
    expect(out).toContain('at PostgreSqlExceptionConverter');
  });

  it('drops a detail that ends the message, and a unique key it names', () => {
    const out = redactText(
      'duplicate key value violates unique constraint\n - detail: Key (email)=(mia@example.test) already exists.',
    );
    expect(out).toBe('duplicate key value violates unique constraint\n - detail: [redacted]');
  });

  it('leaves ordinary prose alone, and hides a Basic credential only after its header', () => {
    for (const text of [
      'Basic information is required',
      'Basic settings were saved for Cookie preferences',
      'Your AIza keys and AKIA ids are fine words',
      'the -----BEGIN of a story',
    ])
      expect(redactText(text)).toBe(text);
    expect(redactText('Authorization: Basic dXNlcjpwYXNz')).toBe('Authorization: Basic [token]');
    expect(redactText('authorization:basic dXNlcjpwYXNz')).toBe('authorization:basic [token]');
    expect(redactText('Set-Cookie: sid=abc123; Path=/')).toBe('Set-Cookie: [redacted]');
    expect(redactText('{"Authorization": "Basic dXNlcjpwYXNz"}')).not.toContain('dXNlcjpw');
    expect(redactText("authorization: 'Basic dXNlcjpwYXNz'")).not.toContain('dXNlcjpw');
    expect(redactText('{"cookie":"sid=abc123"}')).not.toContain('abc123');
  });

  it('hides Basic credentials, Google and AWS key ids, and a private key block', () => {
    const google = `AI${'za'}${'A'.repeat(35)}`;
    const aws = `AK${'IA'}${'B'.repeat(16)}`;
    const pem = [
      `-----BEGIN ${'PRIVATE'} KEY-----`,
      'MIIB',
      'abc',
      `-----END ${'PRIVATE'} KEY-----`,
    ].join('\n');
    const out = redactText(
      `Authorization: Basic dXNlcjpwYXNzd29yZA== ${google} ${aws}\n${pem}\nafter`,
    );
    expect(out).not.toMatch(/dXNlcjpw|AAAAAAAA|BBBBBBBB|MIIB|abc/);
    expect(out).toContain('after');
  });

  it('leaves text without a detail as it was, apart from the usual scrubbing', () => {
    expect(redactText('a plain message')).toBe('a plain message');
  });
});
