import { describe, expect, it } from 'vitest';
import {
  listServices,
  ServiceRow,
  setServiceFields,
  testService,
  turnServiceOff,
  turnServiceOn,
} from './services.ts';

describe('services', () => {
  const routes = [listServices, setServiceFields, turnServiceOn, turnServiceOff, testService];

  it('are for the Owner only, never a device, and every write asks a person first', () => {
    for (const r of routes) {
      expect(r.roles).toEqual(['owner']);
      expect(r).not.toHaveProperty('device');
      expect(r).not.toHaveProperty('preview');
    }
    for (const r of [setServiceFields, turnServiceOn, turnServiceOff, testService])
      expect(r.action.alwaysHuman).toBe(true);
  });

  it('take field values as text, trimmed and bounded', () => {
    const { body } = setServiceFields;
    expect(body.parse({ fields: { apiKey: '  mk_made_up \n' } })).toEqual({
      fields: { apiKey: 'mk_made_up' },
    });
    expect(body.safeParse({ fields: { apiKey: 'x'.repeat(10_001) } }).success).toBe(false);
    expect(body.safeParse({ fields: { apiKey: 1 } }).success).toBe(false);
    expect(body.safeParse({ fields: { '': 'x' } }).success).toBe(false);
  });

  it('list a service as on or off, and a secret without its value', () => {
    const row = {
      key: 'resend',
      channel: 'email',
      label: 'admin.services.names.resend',
      on: true,
      lastTest: null,
      fields: [
        {
          key: 'apiKey',
          label: 'admin.services.fields.resend.apiKey',
          secret: true,
          optional: false,
          generated: false,
          value: null,
          set: true,
        },
      ],
      needs: null,
      changedAt: '2026-10-12T20:00:00.000Z',
      changedBy: '01928c6e-0000-7000-8000-00000000000a',
    };
    expect(ServiceRow.parse(row)).toEqual(row);
    expect(ServiceRow.safeParse({ ...row, on: 'yes' }).success).toBe(false);
  });
});
