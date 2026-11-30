import type { PrototypeVersions } from '@buffcore/contracts/approvals';

export type ResolvedPrototypeVersions = PrototypeVersions & { milestone?: string };

/**
 * Pure metadata selection after the library reader validates source, covers and history.
 * | Declares milestone | Legacy record | Validated milestone | Result                |
 * | No                | No            | Any                 | Empty legacy record   |
 * | No                | Yes           | Any                 | Legacy unchanged      |
 * | Yes               | Any           | No                  | Refused by the reader |
 * | Yes               | Any           | Yes                 | Milestone history     |
 * Milestone signatures are history only until AP1.2 binds their artifact identity.
 * This library does not authorize callers; AP1.1 callers refuse milestone headers.
 */
export function resolveVersions(
  change: string,
  records: { legacy: PrototypeVersions } | { milestone: ResolvedPrototypeVersions },
): ResolvedPrototypeVersions {
  if ('legacy' in records) return records.legacy;
  const record = records.milestone;
  return { change, milestone: record.milestone, versions: record.versions };
}
