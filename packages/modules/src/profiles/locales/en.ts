/** Managed profiles' strings: the English source. */
export default {
  'profiles.actions.create_test_profile': 'Create a test profile',
  'profiles.errors.profilePaused': 'This profile is paused for now. Ask someone on the account.',
  // People's safe actions on a profile (v0.6): their titles and what their AI drafts say.
  'profiles.actions.pause_profile': 'Pause a profile',
  'profiles.actions.resume_profile': 'Resume a profile',
  'profiles.effects.pause':
    'Profile {profile} is paused: no device can act as it, and no new live session starts for it.',
  'profiles.effects.kept': 'Nothing is deleted: its settings and history stay.',
  'profiles.effects.resume': 'The account’s devices can act as profile {profile} again, at once.',
  'profiles.undo.pause': 'Resume {profile} in People.',
  'profiles.undo.resume': 'Pause {profile} again in People.',
} satisfies Record<string, string>;
