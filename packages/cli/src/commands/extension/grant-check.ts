import { resolveComposition } from '@buffcore/server';
import { findRoot, loadComposition } from '../../project.ts';
import { printJson } from '../json.ts';
import { t } from './steps.ts';

/** Apply the start check to installed extensions, including those without local source files. */
export async function extensionGrants(root = findRoot()) {
  const composition = await loadComposition(root);
  try {
    const { extensions } = resolveComposition(composition);
    return { ok: true, extensions: [...extensions].map(([key, grant]) => ({ key, ...grant })) };
  } catch (error) {
    return { ok: false, problem: error instanceof Error ? error.message : String(error) };
  }
}

export async function checkExtensionGrants(options: { json?: boolean }): Promise<void> {
  if (options.json) return printJson(extensionGrants);
  const result = await extensionGrants();
  if (result.problem !== undefined) {
    console.error(result.problem);
    process.exitCode = 1;
  } else {
    console.log(t('extension.check.ok', { count: result.extensions.length }));
  }
}
