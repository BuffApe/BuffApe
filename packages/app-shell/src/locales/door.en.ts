/**
 * The user door's strings (a prototype until approved): the AI clients a member allowed, the page
 * that asks them to allow one, and the API keys a member makes. The English source; Spanish is in
 * `door.es.json`.
 */
export default {
  'shell.account.clients.title': 'AI clients',
  'shell.account.clients.intro':
    'These AI clients act for you in {account}. Each one can do only what you can do, and what it does is recorded under your name and its own.',
  'shell.account.clients.empty':
    'No AI client is connected. Connect one from its own settings, and allow it here when it asks.',
  'shell.account.clients.can': 'Sees what you see and does what you can do in {accounts}.',
  'shell.account.clients.connected': 'Connected {date}',
  'shell.account.clients.lastActed': 'Last acted {when}',
  'shell.account.clients.neverActed': 'Has not acted yet',
  'shell.account.clients.revoke': 'Disconnect',
  'shell.account.clients.revokeLabel': 'Disconnect {name}',
  'shell.account.clients.keys': 'API keys',
  'shell.account.clients.keysHelp': 'For a script or a tool that is not an AI client.',
  'shell.account.clients.ask': 'Disconnect {name}?',
  'shell.account.clients.askStops': '{name} stops being able to act for you at once.',
  'shell.account.clients.askKept': 'What it already did stays in your history.',
  'shell.account.clients.askAgain': 'To use it again, connect it and allow it again.',
  'shell.account.clients.confirm': 'Disconnect',

  'shell.account.aiConsent.title': 'Allow access',
  'shell.account.aiConsent.heading': 'Allow {client} to act for you?',
  'shell.account.aiConsent.as': 'You are signed in as {name} ({email}).',
  'shell.account.aiConsent.account': 'It will act in',
  'shell.account.aiConsent.accountPick': 'Account it acts in',
  'shell.account.aiConsent.will': '{client} will be able to:',
  'shell.account.aiConsent.sees': 'See what you can see in {account}.',
  'shell.account.aiConsent.acts':
    'Do what you can do there, as you. Everything it does is recorded under your name and {client}’s.',
  'shell.account.aiConsent.never':
    'Never more than you can: it can’t do what your role doesn’t allow.',
  'shell.account.aiConsent.human':
    'Things that always need a person still ask you first, whatever {client} says.',
  'shell.account.aiConsent.lasts':
    'You can disconnect it at any time, under AI clients in your account.',
  'shell.account.aiConsent.from': 'From {client}, at {host}. When you answer, you go back there.',
  'shell.account.aiConsent.allow': 'Allow',
  'shell.account.aiConsent.deny': 'Deny',
  'shell.account.aiConsent.brokenTitle': 'This link doesn’t work',
  'shell.account.aiConsent.brokenBody':
    'The AI client that sent you here isn’t known, or the link is too old. Go back to the client and start again.',
  'shell.account.aiConsent.back': 'Back',

  'shell.account.keys.title': 'API keys',
  'shell.account.keys.intro':
    'An API key lets a script or a tool act for you in {account}. It can do what you can do, and no more.',
  'shell.account.keys.human': 'Things that always need a person still ask you first.',
  'shell.account.keys.empty': 'You have no API keys.',
  'shell.account.keys.new': 'Make a key',
  'shell.account.keys.starts': 'Starts with {prefix}',
  'shell.account.keys.expires': 'Expires {date}',
  'shell.account.keys.expired': 'Expired {date}',
  'shell.account.keys.lastUsed': 'Last used {when}',
  'shell.account.keys.neverUsed': 'Never used',
  'shell.account.keys.expiredChip': 'Expired',
  'shell.account.keys.revoke': 'Revoke',
  'shell.account.keys.revokeLabel': 'Revoke {name}',
  'shell.account.keys.ask': 'Revoke {name}?',
  'shell.account.keys.askStops': 'Anything using this key stops working at once.',
  'shell.account.keys.askKept': 'The key can’t be brought back. Make a new one if you need it.',
  'shell.account.keys.sheet': 'Make an API key',
  'shell.account.keys.name': 'Name',
  'shell.account.keys.nameHelp': 'What it is for, like “Nightly export”.',
  'shell.account.keys.lasts': 'Works for',
  'shell.account.keys.days': '{count, plural, one {# day} other {# days}}',
  'shell.account.keys.make': 'Make key',
  'shell.account.keys.onceTitle': 'Your new key: {name}',
  'shell.account.keys.onceHelp':
    'Copy it now. This is the only time it is shown: afterwards only its start is kept.',
  'shell.account.keys.onceUse': 'It works until {date}.',
  'shell.account.keys.copy': 'Copy key',
  'shell.account.keys.copied': 'Copied',
  'shell.account.keys.done': 'Done',
  'shell.settings.aiClients': 'AI clients and keys',
  'shell.settings.aiClientsHelp':
    'Let your own AI assistant act for you, or make a key for a script.',
  'shell.account.asks.title': 'Waiting for you',
  'shell.account.asks.asks': '{by} asks first',
  'shell.account.asks.what': 'It wants to: {action}',
  'shell.account.asks.where': 'In {account} · {when}',
  'shell.account.asks.approve': 'Approve',
  'shell.account.asks.decline': 'Decline',
  'shell.account.asks.help':
    'Approve it and it runs once, as you. Decline it and it never runs. Either way it is recorded.',
} satisfies Record<string, string>;
