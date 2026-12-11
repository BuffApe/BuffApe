// The planning steps' one "Your turn" card (docs/plans/studio-one-thing.md): the agent's questions,
// the second look, the choices made for the person, then the step itself; one thing at a time.
export default {
  'studio.one.turn': 'Your turn',
  'studio.one.busy': '{agent} is working',
  'studio.one.count': '{n} of {total}',
  'studio.one.count.label': 'Part {n} of {total} of this step',
  'studio.one.sending': 'Sending…',
  'studio.one.failed': 'That didn’t go. Try again.',

  'studio.one.ask.from': '{agent} asks · Question {n} of {total}',
  'studio.one.ask.fromOne': '{agent} asks',
  'studio.one.ask.other': 'Answer differently',
  'studio.one.ask.line': '{question} — {answer}',
  'studio.one.reply.label': 'Your answer',
  'studio.one.reply.change': 'What to change',
  'studio.one.reply.help': 'It goes to {agent} in this step’s chat.',
  'studio.one.reply.send': 'Send answer',
  'studio.one.reply.sendChange': 'Send',

  'studio.one.look.title':
    'A second look found {count, plural, one {# thing} other {# things}} to fix',
  'studio.one.look.lead': 'Untick any you want to leave out. {agent} fixes the rest in one go.',
  'studio.one.look.list': 'Things to fix',
  'studio.one.look.fix': 'Fix {count}',
  'studio.one.look.later': 'Not now',
  'studio.one.look.again': 'Look again',
  'studio.one.look.running': 'A second look is reading this step…',
  'studio.one.look.message':
    'Fix {count, plural, one {this thing} other {these # things}} from the second look:',

  'studio.one.work.fixing': '{agent} is fixing {count, plural, one {# thing} other {# things}}',
  'studio.one.work.answers':
    '{agent} is reading your {count, plural, one {answer} other {# answers}}',
  'studio.one.work.step': '{agent} is working on this step',
  'studio.one.work.time': '{seconds} s',
  'studio.one.next': 'Next:',
  'studio.one.next.answers': 'your {count, plural, one {answer} other {# answers}}',
  'studio.one.next.fix': 'fix {count, plural, one {# thing} other {# things}}',
  'studio.one.next.reply': 'your message',
  'studio.one.next.keep': 'keep {count, plural, one {# choice} other {# choices}}',
  'studio.one.next.cancel': 'Cancel {what}',
  'studio.one.next.quote': '“{text}”',

  'studio.one.chose.title': '{agent} chose {count, plural, one {# thing} other {# things}} for you',
  'studio.one.chose.lead': 'Keep them, or change any one.',
  'studio.one.chose.list': 'What {agent} chose',
  'studio.one.chose.keep': 'Keep them',
  'studio.one.chose.change': 'Change',
  'studio.one.chose.changeAbout': 'Change: {choice}',
  'studio.one.chose.draft': 'About “{choice}”: ',

  'studio.one.read.brief': 'Read your brief. Does it say what you want?',
  'studio.one.read.brief.lead': 'When it does, {agent} makes the plan from it.',
  'studio.one.read.plan': 'Read your plan. Is it what you want built?',
  'studio.one.read.plan.lead': 'When it is, {agent} moves on to the brand.',
  'studio.one.read.journeys': 'Read the journeys. Is this how people will use it?',
  'studio.one.read.journeys.lead': 'When it is, {agent} lays out the screens.',
  'studio.one.read.structure': 'Read the structure. Are these the right screens?',
  'studio.one.read.structure.lead': 'When they are, {agent} draws the prototype.',
  'studio.one.read.change': 'Change something',
  'studio.one.save.title': 'Save this step',

  'studio.one.done.label': 'Done on this step',
  'studio.one.done.answered': 'Answered {count, plural, one {# question} other {# questions}}',
  'studio.one.done.auto':
    'Autopilot sent {count, plural, one {# thing} other {# things}} from the second look to {agent}',
  'studio.one.done.fixed': 'Fixed {count, plural, one {# thing} other {# things}}',
  'studio.one.done.fixedTime':
    'Fixed {count, plural, one {# thing} other {# things}} · {seconds} s',
  'studio.one.done.kept': 'Kept {count, plural, one {# choice} other {# choices}}',
  'studio.one.done.skipped': 'Skipped {count, plural, one {# suggestion} other {# suggestions}}',
  'studio.one.done.unfixed':
    'Couldn’t finish fixing {count, plural, one {# thing} other {# things}}',
  'studio.one.doc.brief': 'Your brief so far',
  'studio.one.doc.plan': 'Your plan so far',
  'studio.one.doc.journeys': 'Your journeys so far',
  'studio.one.doc.structure': 'Your structure so far',
};
