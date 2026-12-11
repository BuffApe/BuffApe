// A fresh agent's turns (0.8.43): the review before Save on the planning steps, its setting, and
// the critique as its own turn after a passing full snapshot.
export default {
  'studio.fresh.turn': '{agent} · fresh look · {seconds, plural, one {# second} other {# seconds}}',
  'studio.fresh.setting.label': 'A fresh look before Save',
  'studio.fresh.setting.help':
    'After your agent changes Brief, Plan, Journeys or Structure, a second agent reads the step and lists what to fix. It costs one more turn. It runs with Claude Code only for now; with Codex or OpenCode there is none.',
  'studio.fresh.setting.saving': 'Saving…',
  'studio.fresh.setting.refused': 'Couldn’t save the setting.',
  'studio.fresh.critique.title': 'The critique',
  'studio.fresh.critique.running':
    'The critique is running: a fresh agent reviews the scenes it did not draw.',
  'studio.fresh.critique.done': 'The critique is written in',
  'studio.fresh.critique.failed':
    'The critique did not finish. Take the full snapshot again to run it once more.',
};
