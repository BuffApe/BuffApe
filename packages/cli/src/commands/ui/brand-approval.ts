import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Approval,
  approvalHolds,
  approvalSchema,
  isAgentChoice,
} from '@buffcore/contracts/approvals';
import { type Theme, themes } from '@buffcore/tokens';
import { ApprovalRefusal, approvalRule, signApproval } from '../approval-rules.ts';
import { loadTheme } from '../design/sources.ts';
import { themeHash } from '../design/state.ts';
import { type ThemeSources, themeSources } from '../design/theme-sources.ts';
import { readInsideSync } from './real-file.ts';

export class BrandChanged extends ApprovalRefusal {}

/** The colors and the fingerprint a card must carry come from one resolved source snapshot. */
export async function brandPreview(
  root: string,
): Promise<{ theme: Theme; direction: keyof typeof themes; fingerprint: string }> {
  const sources = themeSources(root);
  const theme = await loadTheme(root, sources);
  const base = theme.extends ?? theme.key;
  if (!Object.hasOwn(themes, base)) throw new Error();
  const direction = base as keyof typeof themes;
  return {
    theme,
    direction,
    fingerprint: await brandFingerprint(root, direction, { theme, sources }),
  };
}

/** Source text under design/, the already resolved tokens, and design words; the direction names its base. */
export async function brandFingerprint(
  root: string,
  direction: keyof typeof themes,
  snapshot?: { theme: Theme; sources: ThemeSources },
): Promise<string> {
  const sources = snapshot?.sources ?? themeSources(root);
  const theme = snapshot?.theme ?? (await loadTheme(root, sources));
  const read = readInsideSync(join(root, 'design', 'DESIGN.md'), [root]);
  if (!read) throw new Error('design/DESIGN.md');
  const design = read.toString('utf8').replace(/\r\n/g, '\n');
  const hash = createHash('sha256')
    .update(JSON.stringify({ theme: themeHash(theme), design, sources: sources.files }))
    .digest('hex');
  return `${direction}:${hash}`;
}

/** Synchronous read/replace after identity lookup keeps signatures from concurrent requests. */
export async function signBrand(
  root: string,
  direction: keyof typeof themes,
  by: string,
  commit: string,
  role?: string,
  agent?: string,
  expectedFingerprint?: string,
  write = true,
): Promise<Approval> {
  const fingerprint = await brandFingerprint(root, direction);
  if (expectedFingerprint !== undefined && fingerprint !== expectedFingerprint)
    throw new BrandChanged();
  const file = join(root, 'design', 'approval.json');
  const earlier = readBrandApproval(root);
  // A different requested base cannot replace a person's approval of the same artifact.
  const sameArtifact = earlier?.signatures.every(
    (signature) =>
      signature.fingerprint.slice(signature.fingerprint.indexOf(':')) ===
      fingerprint.slice(fingerprint.indexOf(':')),
  );
  const previous = isAgentChoice(earlier) || !sameArtifact ? undefined : earlier;
  const record = signApproval(
    previous,
    'brand',
    {
      by: by.trim(),
      at: new Date().toISOString(),
      commit,
      fingerprint,
      ...(role ? { role } : {}),
      ...(agent === undefined ? {} : { agent }),
    },
    approvalRule(root, 'brand'),
  );
  if (!write) return record;
  mkdirSync(join(root, 'design'), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(approvalSchema.parse(record), null, 2)}\n`);
  renameSync(temporary, file);
  return record;
}

export async function brandHolds(root: string): Promise<boolean> {
  try {
    const approval = readBrandApproval(root);
    return (
      !!approval && approvalHolds(approval, new Date()) && (await brandMatches(root, approval))
    );
  } catch {
    return false;
  }
}

/** Match the artifact separately from quorum, so a partial rule isn't called a changed brand. */
export async function brandMatches(
  root: string,
  approval: Approval,
  current?: string,
): Promise<boolean> {
  const direction = approval.signatures[0]?.fingerprint.split(':')[0];
  if (approval.kind !== 'brand' || !Object.hasOwn(themes, direction ?? '')) return false;
  try {
    const fingerprint = current ?? (await brandFingerprint(root, direction as keyof typeof themes));
    return approval.signatures.every((signature) => signature.fingerprint === fingerprint);
  } catch {
    return false;
  }
}

export function readBrandApproval(root: string): Approval | undefined {
  const file = join(root, 'design', 'approval.json');
  return existsSync(file)
    ? approvalSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
    : undefined;
}
