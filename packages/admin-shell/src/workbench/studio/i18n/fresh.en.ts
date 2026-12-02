// A fresh agent's turns (0.8.43): the review before Save on the planning steps, its setting, and
// the critique as its own turn after a passing full snapshot.
export default {
  'studio.fresh.title': 'A fresh look before you save',
  'studio.fresh.intro':
    'A second agent read the plan with fresh eyes. Take what helps; Save works either way.',
  'studio.fresh.running':
    'A second agent is reading this step with fresh eyes. Save works meanwhile.',
  'studio.fresh.none': 'A second agent read this step with fresh eyes and found nothing to add.',
  'studio.fresh.take': 'Take',
  'studio.fresh.leave': 'Leave',
  'studio.fresh.taken': 'Taken: your agent adds it to the plan',
  'studio.fresh.busy': 'Your agent is still working. Take it again when its turn ends.',
  'studio.fresh.message': 'From the fresh look: {finding}',
  'studio.fresh.turn': '{agent} · fresh look · {seconds, plural, one {# second} other {# seconds}}',
  'studio.fresh.setting.label': 'A fresh look before Save',
  'studio.fresh.setting.help':
    'After your agent changes Brief, Plan, Journeys or Structure, a second agent reads the step and lists what to fix. It costs one more turn. It runs with Claude Code only for now; with Codex or OpenCode there is none.',
  'studio.fresh.critique.title': 'The critique',
  'studio.fresh.critique.running':
    'The critique is running: a fresh agent reviews the scenes it did not draw.',
  'studio.fresh.critique.done': 'The critique is written in',
  'studio.fresh.critique.failed':
    'The critique did not finish. Take the full snapshot again to run it once more.',
};
