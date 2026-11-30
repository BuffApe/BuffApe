import { describe, expect, it } from 'vitest';
import type { RouteDef } from '../route.ts';
import {
  ADMIN_EXPORT_DOWNLOAD_PATH,
  adminAskDeletion,
  adminAskExport,
  adminCancelPrivacyRequest,
  adminListPrivacyRequests,
  askDeletion,
  askExport,
  cancelPrivacyRequest,
  EXPORT_DOWNLOAD_PATH,
  listPrivacyRequests,
  PrivacyRequest,
} from './privacy.ts';

describe('privacy routes', () => {
  const members = [askExport, askDeletion, listPrivacyRequests, cancelPrivacyRequest] as RouteDef[];
  const owner = [
    adminAskExport,
    adminAskDeletion,
    adminListPrivacyRequests,
    adminCancelPrivacyRequest,
  ] as RouteDef[];

  it('have a member’s door and the Owner’s, never a device’s or the public’s', () => {
    for (const r of [...members, ...owner]) {
      expect(r.access).toBeUndefined();
      expect(r.actors).toBeUndefined();
      expect(r.preview).toBeUndefined();
    }
    for (const r of members) expect(r.roles).toBeUndefined();
    for (const r of owner) {
      expect(r.roles).toEqual(['owner']);
      expect(r.path.startsWith('/v1/admin/')).toBe(true);
    }
    expect(adminAskDeletion.action).toEqual({ risk: 'high', alwaysHuman: true });
    // Names are unique in the module: the Owner's actions, then the member's door to the same.
    expect([...owner, ...members].map((r) => r.name)).toEqual([
      'request_export',
      'request_deletion',
      'list_requests',
      'cancel_deletion',
      'request_account_export',
      'request_account_deletion',
      'list_account_requests',
      'cancel_account_deletion',
    ]);
    expect(ADMIN_EXPORT_DOWNLOAD_PATH.startsWith('/v1/admin/')).toBe(true);
    expect(EXPORT_DOWNLOAD_PATH.startsWith('/v1/admin/')).toBe(false);
  });

  it('delete a whole account, or one profile named by its ID', () => {
    expect(askDeletion.body.parse({})).toEqual({});
    const profileId = '01928c6e-7000-7000-8000-000000000001';
    expect(askDeletion.body.parse({ profileId })).toEqual({ profileId });
    expect(askDeletion.body.safeParse({ profileId: 'Ana' }).success).toBe(false);
  });

  it('show a request with its dates, and who asked', () => {
    const at = '2026-10-12T00:00:00.000Z';
    const request = {
      id: '01928c6e-7000-7000-8000-000000000001',
      type: 'deletion',
      accountId: '01928c6e-7000-7000-8000-000000000002',
      profileId: null,
      status: 'waiting',
      askedBy: 'system',
      askedByKind: 'system',
      askedAt: at,
      holdUntil: at,
      expiresAt: null,
      endedAt: null,
    };
    expect(PrivacyRequest.parse(request)).toEqual(request);
    expect(PrivacyRequest.safeParse({ ...request, status: 'running' }).success).toBe(false);
  });
});
