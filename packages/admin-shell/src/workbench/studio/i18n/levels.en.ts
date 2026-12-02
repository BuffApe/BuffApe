export default {
  'studio.level.elsewhere': 'Change the development level in {where}.',
  'studio.level.commit': 'Commit:',
  'studio.level.title': 'How involved do you want to be?',
  'studio.level.intro':
    'Choose how your agent works through development. Going live still waits for a person.',
  'studio.level.choices': 'Development level',
  'studio.level.chip': 'Development level: {level}',
  'studio.level.level.auto': 'Autopilot',
  'studio.level.level.guide': 'You drive',
  'studio.level.level.review': 'Review',
  'studio.level.level.lead': 'Lead',
  'studio.level.description.auto':
    'Your agent takes pre-production choices and shows you what it chose. It answers Brief questions, chooses and approves Brand and Prototype, and the studio saves each step. Finished changes merge after checks pass. You can change a choice or revert a merge.',
  'studio.level.description.guide':
    'Your agent proposes each step and waits for a person’s OK. Use Choose for me for one choice.',
  'studio.level.description.review':
    'Your agent works through a whole step, then waits for a person to approve the step.',
  'studio.level.description.lead': 'You lead. Your agent drafts only what you ask for.',
  'studio.level.proposed': 'Selected level',
  'studio.level.committed': 'Saved level',
  'studio.level.effective': 'In effect now',
  'studio.level.status.unknown':
    'The server did not report the saved and in-effect levels, so they are not confirmed.',
  'studio.level.status.unsaved': 'The selected level is not saved yet.',
  'studio.level.unknown': 'Reading…',
  'studio.level.design.unknown':
    'Reading your development level; the studio checks again in a moment. More autonomy still waits for a successful save.',
  'studio.level.status.pending': 'Saving your level choice…',
  'studio.level.status.saved': 'Level saved. The selected level is committed.',
  'studio.level.status.partial': 'Level saved. Git index cleanup failed.',
  'studio.level.status.refused':
    'The level save was refused or could not be confirmed. A change is not confirmed. Try saving this choice again.',
  'studio.level.scope':
    'This saves plan/agents.md, including any other unsaved change in that file. Edits in other files stay outside this save.',
  'studio.level.needsSettings': 'Changing the development level requires the settings right.',
  'studio.level.upgrade': 'More autonomy waits for a successful commit.',
  'studio.level.upgradeStays': 'The saved level stays in effect until then.',
  'studio.level.downgrade':
    'When you choose less autonomy, it takes effect immediately, even if saving fails. The earlier saved level stays in history until the choice is committed.',
  'studio.level.hold': 'Wait for this save before choosing another level.',
  'studio.level.retry': 'Try saving the level again',
  'studio.level.design': 'Before production',
  'studio.level.brand': 'Brand',
  'studio.level.prototype': 'Prototype',
  'studio.level.autoDoor':
    'Agent may approve before production; named-person rules still need people',
  'studio.level.agentSeal': 'Autopilot can approve this',
  'studio.level.personSeal': 'A person approves',
  'studio.level.youSeal': 'You approve',
  'studio.level.sealUnknown': 'Reading who approves…',
  'studio.level.bar.unconfirmed': '{level} · not confirmed',
  'studio.level.bar.saving': '{level} · saving…',
  'studio.level.bar.refused': '{level} · last save refused',
  'studio.level.bar.partial': '{level} · last save had a warning',
  'studio.level.design.auto':
    'Your agent may choose and approve this step for you. Its choice names the agent and the person it acts for. You can change the choice.',
  'studio.level.design.guide':
    'Your agent proposes a choice and waits for a person’s OK. Choose for me delegates this one choice.',
  'studio.level.design.review':
    'Your agent completes the step, then waits for a person’s approval.',
  'studio.level.design.lead':
    'Your agent drafts only when you ask. A person chooses and approves the result.',
  'studio.level.named':
    'A named-person approval rule still needs its named people. A level does not grant their rights or replace their signatures.',
  'studio.level.personOnly': 'At every level',
  'studio.level.release': 'Release and deploy',
  'studio.level.money': 'Money',
  'studio.level.people': 'Named-person approvals',
  'studio.level.only': 'Person only',
  'studio.level.boundary':
    'Release, deployment, money and production actions wait for a person with the required rights. A level does not grant permission.',
  'studio.level.neverAsk.chip': '{level} · Never ask',
  'studio.level.neverAsk.label': 'Never ask',
  'studio.level.neverAsk.help': 'Your agent runs every command without asking you first.',
  'studio.level.neverAsk.warnTitle': 'Your agent won’t ask before it runs anything.',
  'studio.level.neverAsk.warning':
    'Only the limits still stop it: folders of sign-ins or keys, deploys, production settings, git push and downloads. Use it on a computer and product you can afford to reset.',
} as const;
