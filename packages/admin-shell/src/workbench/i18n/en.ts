/** Shared studio command results and controls, in English. */
export default {
  'workbench.code.label': 'Type the code pnpm ape ui printed in your terminal',
  'workbench.code.lasts':
    "It works once, for {minutes, plural, one {# minute} other {# minutes}} after it's printed.",
  'workbench.code.continue': 'Continue',
  'workbench.code.wrong':
    "That code doesn't work: it's mistyped, used or expired. Open the address pnpm ape ui printed, or run it again for a new code.",

  'workbench.run.notRun': 'Not run yet',
  'workbench.run.running': 'Running',
  'workbench.run.passed': 'Passed',
  'workbench.run.failed': 'Failed',
  'workbench.run.took': 'Took {duration}',
  'workbench.run.output': 'The end of its output',
  'workbench.run.files': 'What it made',
  'workbench.summary.done': 'Done.',
  'workbench.summary.exit': 'It stopped with exit code {code}.',
  'workbench.summary.problems':
    '{count, plural, =0 {No problems.} one {# problem to fix.} other {# problems to fix.}}',
  'workbench.summary.checks': '{passed} of {total} checks passed.',
  'workbench.summary.built': 'Built. Its files are below.',
  'workbench.summary.deployed': 'Deployed and healthy.',
  'workbench.summary.rolledBack':
    'The new version failed its health check, so the previous one is running again.',
  'workbench.summary.refused': 'It refused to run. The output says why.',
  'workbench.stack.app': 'App',
  'workbench.stack.admin': 'Admin console',
  'workbench.stack.api': 'API',
  'workbench.stack.state.stopped': 'Stopped',
  'workbench.stack.state.starting': 'Starting',
  'workbench.stack.state.running': 'Running',
  'workbench.stack.state.stopping': 'Stopping',
  'workbench.stack.start': 'Start',
  'workbench.stack.output': "The stack's output",
  'workbench.trouble.offline': "The studio isn't answering. Is ape ui still running?",
  'workbench.trouble.noAnswerYet':
    'No answer yet. The studio may still be working on it; this page shows what it has finished.',
  'workbench.trouble.checking': 'Checking…',
  'workbench.trouble.unanswered':
    'The studio has not answered for {count, plural, one {# minute} other {# minutes}}.',
  'workbench.trouble.noPlan':
    'The studio is answering but has not read the plan for {count, plural, one {# minute} other {# minutes}}.',
  'workbench.trouble.refused':
    'The studio no longer accepts this tab, usually because pnpm ape ui restarted. Open the address it printed last, or run it again.',
  'workbench.database.title': 'Migrations and sample data',
  'workbench.database.migrate': 'Apply migrations',
  'workbench.database.migrateRun': 'Apply',
  'workbench.database.seed': 'Load sample data:',
  'workbench.database.seedRun': 'Load',
  'workbench.builds.web': 'Web',
  'workbench.builds.webHelp': "The app's web export and the admin console's production build.",
  'workbench.builds.android': 'Android',
  'workbench.builds.androidHelp': 'An APK signed for testing, built in Docker.',
  'workbench.builds.ios': 'iOS',
  'workbench.builds.iosHelp': "Through Expo's build service, with your own Expo login.",
  'workbench.builds.run': 'Build',
  'workbench.server.destination': 'SSH destination',
  'workbench.server.destinationHelp': 'As you would type it after ssh.',
  'workbench.server.addressKind': 'Its address',
  'workbench.server.domain': 'A domain',
  'workbench.server.domainHelp': "Public, with HTTPS from Let's Encrypt.",
  'workbench.server.network': 'Only my network',
  'workbench.server.networkHelp':
    "Reached only from your network, with HTTPS from Caddy's own authority.",
  'workbench.server.address': 'Address',
  'workbench.server.deploy': 'Deploy to your server',
  'workbench.server.deployHelp':
    'Builds this commit, backs up, migrates and restarts. If the new version fails its health check, the previous one comes back by itself.',
  'workbench.server.needsDestination': 'Name the server first.',
  'workbench.server.backups': 'Backups',
  'workbench.server.backupTest': 'Test the newest backup',
  'workbench.server.backupTestHelp':
    'Restores it into a scratch database, compares row counts and files, then drops it.',
  'workbench.server.backupTestRun': 'Test',
  'workbench.server.backupList': 'List the backups',
  'workbench.server.backupListHelp': 'The backups in the bucket your settings name, newest first.',
  'workbench.server.backupListRun': 'List',
} as const;
