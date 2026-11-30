export const en = {
  'auto.step.brief': 'Brief',
  'auto.step.plan': 'Plan',
  'auto.step.brand': 'Brand',
  'auto.step.journeys': 'Journeys',
  'auto.step.structure': 'Structure',
  'auto.step.prototype': 'Prototype',
  'auto.step.merge': 'Merge',
  'auto.mergeSubject': 'Merge {change}: {title}',
  'auto.mergeSubjectId': 'Merge {change}',
  'auto.mergeHeld': 'Autopilot merges are held by a person.',
  'auto.mergeHoldUnavailable': 'The Autopilot merge hold could not be saved.',
  'auto.mergePreviewUnavailable': 'The merge preview is unavailable.',
  'auto.alreadyMerged': 'this change is already on main; no new merge was made.',
  'auto.unsaved':
    '{count, plural, one {# file is} other {# files are}} not saved in this change, so nothing was merged. Save {count, plural, one {it} other {them}} first.',
  'auto.mainDirty':
    'Main’s checkout has {count, plural, one {# unsaved file} other {# unsaved files}}{paths}. The merge waits until {count, plural, one {it is} other {they are}} saved.',
  'auto.mainDirtyTimeout':
    'main’s checkout still has {count, plural, one {# unsaved file} other {# unsaved files}} after waiting to merge.',
  'auto.noSavedWork': 'nothing to merge: this change has no saved work.',
  'auto.nothingNew':
    'this change has nothing new to merge: its saved work, if any, is already on main.',
  'auto.turn': 'the coding turn has not finished successfully.',
  'auto.prototypeWhy': 'Prototype drafted by {agent}.',
  'auto.ask': 'Autopilot needs your OK: {reason}',
  'auto.identity': 'the person for this turn is unknown.',
  'auto.right': 'your rights do not include {right}.',
  'auto.protection': 'the committed protected paths cannot be read.',
  'auto.protected':
    'this change touches protected paths ({files}); merge it yourself after review.',
  'auto.more': '{count, number} more',
  'auto.screens':
    'this may change whether a change has screens ({files}), which decides whether it needs its prototype approval; review it and save it yourself.',
  'auto.record':
    'the saved choices cannot be read or recorded. Check what was saved before continuing.',
  'auto.artifact': 'the step or its saved prototype version is unknown.',
  'auto.servers': 'start the dev server from Dev server, then Autopilot goes on.',
  'auto.snapshot': 'a fresh prototype snapshot has not passed; check its run before continuing.',
  'auto.rule': 'this approval names people and needs their own signatures.',
  'auto.chosen': 'Chosen by {agent} for you. {detail}',
  'auto.saved': 'Saved {step}.',
  'auto.merged': 'Merged {change}. To undo, copy: {command}',
  'auto.revert':
    '{change} is on main, but no safe command to undo this kind of merge is known; look at main before continuing.',
  'auto.failed': 'the action could not be confirmed. Check its result before continuing.',
};
