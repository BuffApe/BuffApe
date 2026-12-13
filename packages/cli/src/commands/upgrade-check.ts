import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './link.ts';
import { type CheckOptions, latestRelease, registryFor } from './update-check.ts';
import {
  noticeLine,
  productName,
  summarize,
  type UpdateSummary,
  updateT,
} from './update-notice.ts';
import { upgrade } from './upgrade.ts';
import { pinOf } from './upgrade-files.ts';

/** `ape upgrade --check`'s text: the line, the highlights newest first, and the steps. */
export function checkText(summary: UpdateSummary): string {
  const out = [noticeLine(summary)];
  for (const release of summary.releases) {
    out.push('', `v${release.version}${release.date ? ` (${release.date})` : ''}`);
    for (const line of release.lines)
      out.push(`  ${updateT(`update.kind.${line.kind}`)} · ${line.text}`);
  }
  out.push('');
  if (summary.steps.length === 0) out.push(updateT('update.stepsNone'));
  else {
    const list = summary.steps.map((version) => `v${version}`).join(', ');
    out.push(updateT('update.steps', { count: summary.steps.length, list }));
    if (summary.steps.length > 1) out.push(updateT('update.stepsMany'));
  }
  const link = summary.changelog ?? '';
  if (summary.olderUnlisted) out.push(updateT('update.older', { link }));
  else if (link) out.push(updateT('update.fullNotes', { link }));
  return out.join('\n');
}

/**
 * `ape upgrade --check`: asks the registry now, and prints what is new since the product's
 * release and whether it needs steps. Changes nothing but the check's cache. True when it could
 * tell (up to date, or behind).
 */
export async function runCheck(root: string, json = false, options: CheckOptions = {}) {
  const registry = registryFor(root, options.env);
  const latest = await latestRelease(root, { ...options, fresh: true });
  const current = pinOf(readFileSync(join(root, 'buffcore.config.ts'), 'utf8'));
  const summary = latest ? summarize(root, latest) : null;
  if (json) {
    const updateNotice = summary ? noticeLine(summary) : null;
    console.log(
      JSON.stringify({ current, latest: latest?.version ?? null, summary, updateNotice }),
    );
  } else if (!latest) console.log(updateT('update.unreachable', { registry }));
  else if (!summary) console.log(updateT('update.upToDate', { name: productName(root), current }));
  else console.log(checkText(summary));
  return latest !== null;
}

/** `ape upgrade`: `--check`, or `--to <version | latest>`. */
export async function upgradeCommand(options: {
  to?: string;
  check?: boolean;
  notesFrom?: string;
  json?: boolean;
}): Promise<void> {
  if (options.check) {
    if (!(await runCheck(repoRoot(), options.json))) process.exitCode = 1;
    return;
  }
  if (!options.to) throw new Error(updateT('update.needsTo'));
  let to = options.to;
  if (to === 'latest') {
    const root = repoRoot();
    const latest = await latestRelease(root, { fresh: true });
    if (!latest) throw new Error(updateT('update.noLatest', { registry: registryFor(root) }));
    to = latest.version;
  }
  await upgrade({ ...options, to });
}
