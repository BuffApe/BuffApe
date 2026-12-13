// The planning steps' one "Your turn" card (docs/plans/studio-one-thing.md): the step's decisions
// (the agent's questions and the choices made for the person, sent as one batch), the second look,
// then the step itself; one thing at a time.
export default {
  'studio.one.turn': 'Your turn',
  'studio.one.busy': '{agent} is working',
  'studio.one.count': '{n} of {total}',
  'studio.one.count.label': 'Part {n} of {total} of this step',
  'studio.one.sending': 'Sending…',
  'studio.one.failed': 'That didn’t go. Try again.',

  'studio.one.ask.fromOne': '{agent} asks',
  'studio.one.ask.other': 'Answer differently',
  'studio.one.ask.own': 'Write your answer',
  'studio.one.ask.line': '{question} — {answer}',
  'studio.one.reply.label': 'Your answer',
  'studio.one.reply.change': 'What to change',
  'studio.one.reply.help': 'It goes to {agent} in this step’s chat.',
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

  'studio.one.chose.change': 'Change',

  'studio.one.decide.ask': '{agent} asks · {n} of {total}',
  'studio.one.decide.chose': '{agent} chose this for you · {n} of {total}',
  'studio.one.decide.choseOne': '{agent} chose this for you',
  'studio.one.decide.choseLead':
    'Keep it and {agent} goes ahead with it. Change it to tell {agent} what you want instead.',
  'studio.one.decide.keep': 'Keep',
  'studio.one.decide.kept': 'Keep as chosen',
  'studio.one.decide.use': 'Use this answer',
  'studio.one.decide.help': '{agent} gets it with your other answers, all at once.',
  'studio.one.decide.back': 'Back',
  'studio.one.decide.yours': 'Your answer: {answer}',
  'studio.one.decide.review': 'Check your answers',
  'studio.one.decide.reviewLead': 'Change any of them, then send them to {agent} all at once.',
  'studio.one.decide.list': 'Your answers',
  'studio.one.decide.changeAbout': 'Change your answer to: {item}',
  'studio.one.decide.send': 'Send {count, plural, one {# answer} other {# answers}}',
  'studio.one.decide.changeLine': 'Change “{choice}”: {answer}',
  'studio.one.decide.again':
    '{agent} asked again before your answers went. Your own words are here: send them, or cancel.',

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
  'studio.one.done.answered': 'Sent {count, plural, one {# answer} other {# answers}}',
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
