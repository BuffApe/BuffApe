import { describe, expect, it } from 'vitest';
import { ServiceFieldRow, setServiceFields } from './services.ts';

describe('service secret references', () => {
  const parse = (value: unknown) =>
    setServiceFields.body?.safeParse({ fields: { password: value } });
  it('accepts literals and opaque nonblank keys without trimming a reference', () => {
    expect(parse(' literal ')?.data).toEqual({ fields: { password: 'literal' } });
    expect(parse({ ref: ' mail/password ' })?.data).toEqual({
      fields: { password: { ref: ' mail/password ' } },
    });
    expect(parse({ ref: 'x'.repeat(1000) })?.success).toBe(true);
  });
  it.each([
    null,
    42,
    [],
    {},
    { ref: '' },
    { ref: ' \n' },
    { ref: 1 },
    { ref: 'x', value: 'secret' },
    { ref: 'x'.repeat(1001) },
  ])('rejects malformed references: %j', (value) => {
    expect(parse(value)?.success).toBe(false);
  });
  it('makes the external flag optional and keeps a secret value nullable', () => {
    const field = {
      key: 'password',
      label: 'label',
      secret: true,
      optional: true,
      generated: false,
      set: true,
      value: null,
    };
    expect(ServiceFieldRow.parse(field)).toEqual(field);
    expect(ServiceFieldRow.parse({ ...field, external: true })).toMatchObject({
      value: null,
      external: true,
    });
  });
  it.each(['\u0000', '\u0001', '\t', '\n', '\r', '\u007f', '\u0085', '\u2028', '\u2029'])(
    'rejects a reference containing a control character or newline (%#)',
    (character) => expect(parse({ ref: `mail/${character}password` })?.success).toBe(false),
  );
});
