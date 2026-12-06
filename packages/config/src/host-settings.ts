/**
 * The host's path (HS1): one service and the fields of it the host's agent may read and propose
 * changes to (`hostSettings` in `buffcore.config.ts`). An allow-list, never a free-form key; the
 * proposals wait for an Owner in Automation › Approvals, so the `automation` feature is needed.
 */
export interface HostSettingsConfig {
  /** The service's key, as a module declares it (e.g. `smtp`). */
  service: string;
  /** Its fields the host may read and propose (a secret one only as a reference). */
  fields: readonly string[];
}

const KEY = /^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/;

export function hostSettingsProblems(
  host: HostSettingsConfig | undefined,
  features: readonly string[],
): string[] {
  if (host === undefined) return [];
  const problems: string[] = [];
  if (typeof host.service !== 'string' || !KEY.test(host.service))
    problems.push("hostSettings.service is a service's key (e.g. smtp)");
  const fields = Array.isArray(host.fields) ? host.fields : [];
  if (fields.length === 0 || fields.some((f) => typeof f !== 'string' || !KEY.test(f)))
    problems.push('hostSettings.fields lists at least one of its field keys');
  if (new Set(fields).size !== fields.length)
    problems.push('hostSettings.fields lists a field twice');
  if (!features.includes('automation'))
    problems.push('hostSettings needs "automation": an Owner approves each change in Approvals');
  return problems;
}
