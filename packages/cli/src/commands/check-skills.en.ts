export const en = {
  'skills.command':
    "Fail on a BuffCore skill out of shape: its description's trigger form and length, the person-started flag, the long skills' size and references, ape-diagnose's gates, questions in rounds",
  'skills.form':
    '{skill}: the description is not in trigger form ("<what it is>. Use when <case>, <case>.")',
  'skills.length': '{skill}: the description is {length} characters, over {limit}',
  'skills.flag':
    '{skill}: a person starts it, so its front matter needs disable-model-invocation: true',
  'skills.size':
    '{skill}: SKILL.md is {size} bytes, over {limit}: move branch-only detail to references/',
  'skills.noReferences': '{skill}: a long skill with no pointer into references/',
  'skills.pointer': '{skill}: {file} points at {target}, which does not exist',
  'skills.orphan': '{skill}: {file} is in references/ but SKILL.md never points at it',
  'skills.missing': '{skill} is missing',
  'skills.gate': '{skill}: the gate "{gate}" is missing',
  'skills.rounds': '{skill}: it has the agent ask the owner, but never says to ask in rounds',
  'skills.roundWording': '{skill}: the question-round wording "{words}" is missing',
  'skills.copyMissing':
    '{skill}: .agents/skills has no copy of it: copy .claude/skills/{skill} there',
  'skills.copyDiffers':
    '{skill}: its copy in .agents/skills differs from .claude/skills/{skill}: copy it again',
  'skills.copyStray':
    '{skill}: .agents/skills has a copy of it, but .claude/skills has no such skill: remove the copy',
} as const;
