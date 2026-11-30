import { register } from 'tsx/esm/api';

register();
const { snapshotFailure } = await import('../commands/ui/snapshot-problems.ts');
const { checkAfterMerge } = await import('../commands/ui/post-merge.ts');
const [root, commit, mode] = process.argv.slice(2);
const ready = new Promise((resolve) => process.once('message', resolve));
const result = await checkAfterMerge(root, { ok: true, commit }, async () => {
  process.send({ type: 'started' });
  if (mode === 'wait') {
    await ready;
    return { state: 'failed', diagnostics: snapshotFailure(root) };
  }
  return { state: 'passed', diagnostics: snapshotFailure(root) };
});
process.send({ type: 'result', result });
process.disconnect();
