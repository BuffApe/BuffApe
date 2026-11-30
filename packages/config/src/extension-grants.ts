/** What a product lets one extension do. A grant wider than what it declares is fine. */
export interface ExtensionGrant {
  /** Its package, e.g. `@buffcore/feedback`. */
  package: string;
  /** The sensitive kinds it may hold or receive (e.g. `content`). */
  reads?: readonly string[];
  /** The hosts it may call, through `outbound(ctx)`. */
  hosts?: readonly string[];
  /** The hosts granted to receive people's data (its manifest's `places`). */
  places?: readonly string[];
  /** The account upload kinds it may store through `storeUpload(ctx, input)`. */
  uploads?: readonly string[];
}

/** A kind's name is a path segment in `POST /v1/uploads/<kind>`. */
export const isUploadKind = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(value);

/** Upload kinds in an extension's declaration or grant, either optional or listed. */
export const uploadKindsFit = (value: unknown): boolean =>
  value === undefined || (Array.isArray(value) && Array.from(value).every(isUploadKind));

const isStrings = (value: unknown) =>
  value === undefined || (Array.isArray(value) && value.every((v) => typeof v === 'string'));

export function grantProblems(grants: Readonly<Record<string, ExtensionGrant>>): string[] {
  return Object.entries(grants).flatMap(([key, grant]) => {
    const problems: string[] = [];
    if (typeof grant?.package !== 'string' || !grant.package)
      problems.push(`extensions.${key} needs its package, e.g. package: '@acme/${key}'`);
    if (!isStrings(grant?.reads) || !isStrings(grant?.hosts))
      problems.push(`extensions.${key}: reads and hosts are lists of names`);
    if (!isStrings(grant?.places)) problems.push(`extensions.${key}: places is a list of hosts`);
    if (!uploadKindsFit(grant?.uploads))
      problems.push(`extensions.${key}: uploads is a list of upload kind names`);
    return problems;
  });
}
