import { workbenchApprovalCopy } from '@buffcore/contracts/workbench';

export const en = {
  ...workbenchApprovalCopy.en,
  'places.person':
    'Only the signed-in person with permission to approve places can approve them in Work.',
  'places.change': 'This change is not in the plan.',
  'places.branch': 'Open the planned branch in its own Studio worktree before approving places.',
  'places.none': 'This change has no places waiting for approval.',
  'places.stale': 'The places have changed. Review the updated card before approving.',
  'places.uncommitted':
    'plan/places.json has uncommitted changes. Review git diff HEAD -- plan/places.json, then restore it with git checkout -- plan/places.json or commit it from a terminal.',
  'places.link':
    'plan/places.json or a parent below the product root is a link. Use an ordinary file and directory before approving or checking places.',
  'places.rule':
    'The recorded approval for {extension} sending people’s data to {host} uses a different rule. This build follows the product’s rule in plan/approvals.md, or its single-person default. Run ape extension approve-places and commit plan/places.json.',
  'places.record':
    'plan/places.json is not a valid places approval record. Fix it before approving or checking places.',
  'places.identity': 'Set git config user.email before approving places.',
  'places.unknown': 'No grant declares {extension} sending to {host}.',
  'places.missing':
    '{extension} sends people’s data to {host} without a holding approval. Run ape extension approve-places and commit plan/places.json.',
  'places.terminal':
    'A person must approve these places in a terminal with ape extension approve-places, or in the studio. Flags cannot approve them.',
  'places.question': 'Approve these new places for people’s data? Type yes: ',
  'places.declined': 'No places were approved.',
  'places.saved': 'Recorded your places approval in plan/places.json.',
  'places.waiting':
    'Your signature is recorded; the places approval still needs the other people named by its rule.',
  'places.command': 'Ask a person to approve every missing place for people’s data',
  'places.installYes':
    'Grant installation permissions without asking; new data destinations still need a person',
  'places.check':
    'Fail when an extension’s declared place for people’s data has no holding approval',
} as const;
