/** AI strings: the English source. */
export default {
  'ai.actions.save_profile_draft': 'Save an AI profile draft',
  'ai.actions.discard_profile_draft': 'Discard an AI profile draft',
  'ai.actions.start_replay': 'Compare an AI profile draft with the published version',
  'ai.actions.publish_profile': 'Publish an AI profile',
  'ai.actions.roll_back_profile': 'Restore the previous AI profile',
  'ai.errors.profileRefused':
    "This profile can't run for this purpose here. Check that each model is cleared for its class and set up.",
  'ai.errors.replayNeeded':
    'Compare the draft with the published version first: its models, choice or instructions changed.',
  'ai.errors.draftUnchanged': 'The draft is the same as the published version.',
  'ai.errors.replayNoCases':
    'There is nothing to compare on: no logged calls it may use and no test set in this language.',
  'ai.errors.rollBackStale':
    'Something else was published since you opened this page. Open the history again.',
} satisfies Record<string, string>;
