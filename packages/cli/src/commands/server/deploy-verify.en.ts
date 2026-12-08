export const en = {
  'deploy.verify.none':
    "This product has no verify script, so the full check doesn't run before the ship (a product made before it); its lint runs instead.",
  'deploy.verify.start': 'Running pnpm verify, the full check, on the commit to ship...',
  'deploy.verify.failed':
    'Deploy refused: pnpm verify failed (exit code {code}); its output above names the check that failed, such as lint. Nothing was built or sent.',
  'deploy.verify.tasks':
    'Deploy refused: pnpm verify failed. Failing checks: {tasks}. Nothing was built or sent.',
};
