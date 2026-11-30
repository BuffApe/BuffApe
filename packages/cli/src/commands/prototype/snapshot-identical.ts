// Two different scenes whose shots are the same picture: a flow's steps can end up below the
// first screen, or a view can ignore its props, and the review would show one scene twice.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { PrototypeProblem } from '@buffcore/contracts/prototype';
import type { Theme } from '@buffcore/tokens';
import { t } from './messages.ts';
import type { SnapshotReport } from './report.ts';
import { lookKey, photographed } from './snapshot-themes.ts';

/** The detail holds at most this many characters. */
const DETAIL_MAX = 300;

/**
 * The sentence for `keys`, whole: when every name does not fit the detail's limit, the first ones
 * are named and the rest counted, so the instruction is never cut off.
 */
function sentence(keys: readonly string[]): string {
  let detail = '';
  for (let named = keys.length; named >= 1; named--) {
    const scenes =
      named === keys.length
        ? keys.join(', ')
        : t('prototype.identicalMore', {
            scenes: keys.slice(0, named).join(', '),
            count: String(keys.length - named),
          });
    detail = t('prototype.identical', { scenes });
    if (detail.length <= DETAIL_MAX) break;
  }
  return detail;
}

/**
 * One problem for each theme and mode in which two or more different scenes have byte-identical
 * shots (the same scene in several themes is never compared). `out` is the folder holding the
 * shots now; a shot that is not there is skipped.
 */
export async function identicalProblems(
  out: string,
  scenes: SnapshotReport['scenes'],
  looks: readonly Theme[],
  product: string,
): Promise<PrototypeProblem[]> {
  const found: PrototypeProblem[] = [];
  for (const theme of looks) {
    for (const mode of Object.keys(theme.color)) {
      if (!photographed(theme.key, mode, product)) continue;
      const key = lookKey(theme.key, mode);
      const byHash = new Map<string, string[]>();
      for (const scene of scenes) {
        const path = scene.screenshots[key];
        const bytes = path && (await readFile(join(out, basename(path))).catch(() => undefined));
        if (!bytes) continue;
        const hash = createHash('sha256').update(bytes).digest('hex');
        byHash.set(hash, [...(byHash.get(hash) ?? []), scene.key]);
      }
      for (const keys of byHash.values()) {
        if (keys.length < 2) continue;
        found.push({
          check: 'identical',
          scene: keys[0] as string,
          theme: theme.key,
          mode,
          detail: sentence(keys),
        });
      }
    }
  }
  return found;
}
