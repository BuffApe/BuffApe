export const en = {
  'fresh.review':
    'You are a fresh reviewer, not the agent that wrote this step. Follow AGENTS.md. Read only: change no file and run no command. The step: {step}. Its files: {files}. The earlier steps’ files: {earlier}. Read the step’s files; of the earlier steps’ files, list each one’s headings first (lines starting “## ”) and read only the sections this step depends on. Then check the step against the brief, the earlier steps and the product’s rules in AGENTS.md: what is missing, what contradicts an earlier step, what breaks a rule. Reply with only one JSON object, nothing before or after it, in this shape:',
  'fresh.reviewLimit':
    'At most seven findings, each one plain sentence written to the person, who is not technical, in their product’s own words, with no plan number (such as C-013 or J17), file name or engineering word: what is wrong and the fix; an empty list when the step holds up. Leave out anything only the person can do (confirm, approve, decide, or answer an open question): they confirm the step with the page’s own button.',
  'fresh.example': 'One sentence to the person: what is wrong, and the fix.',
  'fresh.none': 'none yet',
  'fresh.againRunning': 'The agent is still working on this step. Look again once it’s done.',
  'fresh.replaced': 'These suggestions were replaced by a newer look at this step.',
  'fresh.againOff': 'The second look is off in the agent settings.',
  'fresh.againAgent': 'The second look reads only a step Claude Code plans in its own chat.',
  'fresh.againClosing': 'The studio is closing.',
  // The page's Fix words (studio.one.look.message): Autopilot sends the same message.
  'fresh.fix': 'Fix {count, plural, one {this thing} other {these # things}} from the second look:',
  'fresh.autoLeft': 'Autopilot left the second look’s findings for you: {reason}',
  'fresh.autoOff': 'the level is no longer Autopilot.',
  'fresh.autoEmail': 'the Git email of this computer could not be read (git config user.email).',
  'fresh.autoFailed':
    'Autopilot’s fix for the second look didn’t finish, so its findings wait for you.',
  'fresh.autoTaken': 'Autopilot already sent these findings to the step’s chat.',
  'fresh.secret': 'The fresh turn’s answer quoted a value from {file}, so the studio dropped it.',
  'fresh.critique':
    'Follow AGENTS.md and the ape-critique skill: read .claude/skills/ape-critique/SKILL.md first, since this turn loads no skills by itself. You are the fresh agent it asks for: you did not draw these scenes, so read the repository and the passing full snapshot ({report}), not anyone’s account of them. Read only: change no file; you may run exactly `pnpm ape design check` and `pnpm ape i18n check`. In this fresh studio turn you do not write design/critique.md: reply with the report’s full Markdown in the skill’s shape (from “# Critique” through Scores, the seven dimensions, Keep, Fix and Quick wins) and nothing else, and the studio writes the file.',
};
