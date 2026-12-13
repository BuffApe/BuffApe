// English words of usage.ts: `ape usage`.
export const en = {
  'usage.help': 'Usage sharing: show the answer and the log, or turn it on or off',
  'usage.on.help': 'Share usage events (your own yes; nothing turns this on by itself)',
  'usage.off.help': 'Stop sharing usage events, at once',
  'usage.log.help': 'Every usage event made on this computer, sent or not',
  'usage.json': 'print JSON',
  'usage.sample.help': 'Examples of the events that are sent',
  'usage.reset.help': 'Make a new install ID (the old one is no longer used)',
  'usage.forget.help': 'Delete what was sent under this install ID, and make a new one',
  'usage.answer.on': 'Usage sharing is on.',
  'usage.answer.off': 'Usage sharing is off.',
  'usage.answer.none':
    'Usage sharing is off: you have not answered yet. `ape usage on` turns it on.',
  'usage.switches': 'Nothing is sent while {switches} is set.',
  'usage.empty': 'No events yet.',
  'usage.line': '{at}  {state}  {name}  {props}',
  'usage.state.queued': 'waiting',
  'usage.state.sent': 'sent',
  'usage.state.dropped': 'not sent',
  'usage.turned.on':
    'Thank you. Usage sharing is on: small events, never your code, data, prompts, file names or keys. `ape usage log` shows each one.',
  'usage.turned.off': 'Usage sharing is off. Nothing more is sent.',
  'usage.reset': 'A new install ID is in use. Nothing waiting under the old one will be sent.',
  'usage.forgotten':
    "What was sent under this install ID is deleted, nothing waiting will be sent, and a new install ID is in use. Events sent under an ID you reset earlier can't be deleted from here.",
  'usage.forget.failed':
    "Couldn't reach {home}. Nothing was deleted, and nothing is sent until it is: run `ape usage forget` again.",
  'usage.forget.pending':
    "A forget hasn't finished, so nothing is sent under any ID. Run `ape usage forget` again first.",
  'usage.forget.off': "The project's home is turned off (APE_COMMUNITY_URL is empty).",
  'usage.ask.title': "Help shape the studio while it's young?",
  'usage.ask.why':
    "If you say yes, it sends small events like these, and never your code, your app's data,\nyour prompts, file names or keys:",
  'usage.ask.log':
    'Every event shows in `ape usage log` as it is sent; `ape usage off` turns it off at any time.',
  'usage.ask.list': 'The list of events: {url}',
  'usage.ask.question': 'Share usage? [y/N] ',
};
