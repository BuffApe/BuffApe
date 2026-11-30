export const en = {
  'change.branch.unknown':
    "Can't tell which branch to check: detached HEAD in CI needs GITHUB_HEAD_REF or GITHUB_REF_NAME.",
  'change.branch.none': 'Nothing to check: this is not a change branch.',
  'change.trailers.description':
    'Check Change and Task trailers on every non-merge commit in a range',
  'change.trailers.json': 'the result as JSON; exit 0 ok, 1 invalid trailers, 2 could not run',
  'change.trailers.git': 'Could not run git {command}: {detail}',
  'change.trailers.range': 'Invalid commit range: {range}',
  'change.trailers.missing': '{commit}: end the message with Change: {id} and Task: <short task>.',
  'change.trailers.id': 'C-<number>',
  'change.trailers.passed': 'Commit trailers passed: {range}.',
  'change.trailers.noBase':
    'No main branch to compare with: neither origin/main nor main exists. Name a range: pnpm ape change trailers <base>..HEAD.',
};
