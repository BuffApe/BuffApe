export const en = {
  'auto.step.brief': 'the Brief',
  'auto.step.plan': 'the Plan',
  'auto.step.brand': 'the Brand',
  'auto.step.journeys': 'the Journeys',
  'auto.step.structure': 'the Structure',
  'auto.step.prototype': 'the Prototype',
  'auto.step.merge': 'the merge',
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
  'auto.saved':
    '{count, plural, =0 {Autopilot saved {step}.} one {Autopilot saved {step}. It still needs your answer.} other {Autopilot saved {step}. It still needs your answers to # questions.}}',
  'auto.merged': 'Autopilot merged {change}. To undo, copy: {command}',
  'auto.revert':
    '{change} is on main, but no safe command to undo this kind of merge is known; look at main before continuing.',
  'auto.notYet':
    'This agent isn’t on Autopilot yet; pick Claude Code, Codex or OpenCode for Autopilot.',
  'auto.failed': 'the action could not be confirmed. Check its result before continuing.',
  'auto.ai.floor':
    'this version waits for a person: its report did not draw the floor for every scene.',
  'auto.ai.selector':
    'this version waits for a person: its report does not say whether the selector ran.',
  'auto.ai.checks': 'this version waits for a person: a check in its report did not pass.',
  'auto.ai.critique':
    'this version waits for a person: design/critique.md does not review this commit.',
  'auto.ai.p0': 'this version waits for a person: the critique names a P0.',
  'auto.ai.agreement':
    'this version waits for a person: the second selector turn added looks that were not drawn, or did not answer.',
  'auto.ai.agent':
    'this version waits for a person: the approver runs only with Claude Code or Codex ({agent} is set for validation and has no read-only turn).',
  'auto.ai.codex-sandbox':
    'this version waits for a person: Codex’s elevated Windows sandbox is not set up (set it up once in Codex, then try again).',
  'auto.ai.ci': 'this version waits for a person: no approver turn runs in tests or CI.',
  'auto.ai.launch': 'this version waits for a person: the approver turn could not start.',
  'auto.ai.failed': 'this version waits for a person: the approver turn failed.',
  'auto.ai.timeout':
    'this version waits for a person: the approver turn took longer than {seconds} seconds.',
  'auto.ai.shape': 'this version waits for a person: the approver answered out of shape.',
  'auto.ai.builder':
    'this version waits for a person: the approver could not prove it is not the agent that built the change.',
  'auto.ai.declined': 'this version waits for a person: the approver declined ({reason}).',
  'auto.ai.critic':
    "this version waits for a person: the studio's critique turn for this report did not finish ({why}).",
  'auto.ai.secret':
    'this version waits for a person: the approver’s answer quoted a value from {file}, so it was dropped.',
  'auto.ai.why.secret': 'its answer quoted a value from {file} and was dropped',
  'auto.ai.why.ci': 'tests or CI',
  'auto.ai.why.launch': 'it could not start',
  'auto.ai.why.failed': 'it failed',
  'auto.ai.why.timeout': 'it took too long',
  'auto.ai.why.shape': 'its answer was out of shape',
};
