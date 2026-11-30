/**
 * Failed jobs strings (E5): the dead-letter list. The
 * English source; Spanish is in `jobs.es.json`.
 */
export default {
  'admin.jobs.title': 'Failed jobs',
  'admin.jobs.sub':
    'Work the server does in the background that failed after its retries. Run one again once its cause is fixed, or drop it.',
  'admin.jobs.keep':
    'A failed job waits here {days, number} days after its last try, then it is dropped. It goes sooner when the person it is about has their data deleted.',
  'admin.jobs.cols.job': 'Job',
  'admin.jobs.cols.error': 'Last error',
  'admin.jobs.cols.failed': 'Failed',
  'admin.jobs.cols.decide': 'Decide',
  'admin.jobs.tries': '{count, plural, one {Ran # time} other {Ran # times}}',
  'admin.jobs.noError': 'No error was recorded.',
  'admin.jobs.dropsOn': 'Drops on {date}',
  'admin.jobs.retry': 'Run again',
  'admin.jobs.retryNamed': 'Run {name} again',
  'admin.jobs.drop': 'Drop',
  'admin.jobs.dropNamed': 'Drop {name}',
  'admin.jobs.empty': 'No job has failed. Each one finished, or is still being retried.',
  'admin.jobs.ask.retry.title': 'Run {name} again?',
  'admin.jobs.ask.retry.change':
    'It runs now, with its tries afresh. If it fails again, it comes back here.',
  'admin.jobs.ask.drop.title': 'Drop {name}?',
  'admin.jobs.ask.drop.change': 'It never runs, and leaves this list.',
  'admin.jobs.ask.drop.undo': 'This can’t be undone: what it would have done doesn’t happen.',
};
