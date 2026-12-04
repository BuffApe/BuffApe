export const en = {
  'fresh.review':
    'You are a fresh reviewer, not the agent that wrote this step. Follow AGENTS.md. Read only: change no file and run no command. The step: {step}. Its files: {files}. The earlier steps’ files: {earlier}. Read the step’s files; of the earlier steps’ files, list each one’s headings first (lines starting “## ”) and read only the sections this step depends on. Then check the step against the brief, the earlier steps and the product’s rules in AGENTS.md: what is missing, what contradicts an earlier step, what breaks a rule. Reply with only one JSON object, nothing before or after it, in this shape:',
  'fresh.reviewLimit':
    'At most seven findings, each one plain sentence the person can act on; an empty list when the step holds up.',
  'fresh.example': 'One sentence the person can act on.',
  'fresh.none': 'none yet',
  'fresh.secret': 'The fresh turn’s answer quoted a value from {file}, so the studio dropped it.',
  'fresh.critique':
    'Follow AGENTS.md and the ape-critique skill: read .claude/skills/ape-critique/SKILL.md first, since this turn loads no skills by itself. You are the fresh agent it asks for: you did not draw these scenes, so read the repository and the passing full snapshot ({report}), not anyone’s account of them. Read only: change no file; you may run exactly `pnpm ape design check` and `pnpm ape i18n check`. In this fresh studio turn you do not write design/critique.md: reply with the report’s full Markdown in the skill’s shape (from “# Critique” through Scores, the seven dimensions, Keep, Fix and Quick wins) and nothing else, and the studio writes the file.',
};
