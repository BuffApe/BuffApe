// The server's privacy requests as the Privacy tab shows them: who asked by name, where each
// stands (a waiting export is being made, a waiting deletion is held), and the date that goes
// with it. A ready export past its date shows expired before the daily job marks it.
import type { PrivacyRequest } from '@buffcore/contracts/privacy';
import type { AccountNames } from './names.ts';
import type { PrivacyRequestRow, PrivacyStatus } from './types.ts';

function statusOf(r: PrivacyRequest, now: number): PrivacyStatus {
  if (r.status === 'waiting') return r.type === 'export' ? 'running' : 'held';
  if (r.status === 'ready' && r.expiresAt && Date.parse(r.expiresAt) <= now) return 'expired';
  return r.status;
}

function untilOf(r: PrivacyRequest, status: PrivacyStatus): string | null {
  if (status === 'running') return null;
  if (status === 'held') return r.holdUntil;
  if (status === 'ready' || status === 'expired') return r.expiresAt ?? r.endedAt;
  return r.endedAt;
}

export function toPrivacyRows(
  requests: readonly PrivacyRequest[],
  names: AccountNames,
  system: string,
  now = Date.now(),
): PrivacyRequestRow[] {
  return requests.map((r) => {
    const status = statusOf(r, now);
    return {
      id: r.id,
      type: r.type === 'export' ? 'export' : 'delete',
      about: r.profileId ? 'profile' : 'account',
      profile: r.profileId ? names.profile(r.profileId) : null,
      askedBy:
        r.askedByKind === 'operator'
          ? names.operator(r.askedBy)
          : r.askedByKind === 'system'
            ? system
            : names.member(r.askedBy),
      askedAt: r.askedAt,
      status,
      until: untilOf(r, status),
      reason: null,
    };
  });
}
