/**
 * Connect strings: Admin › API keys, gateway keys, MCP clients and the OAuth consent page (the
 * `api-keys` and `mcp-server` features, v0.6). The English source; Spanish is in `connect.es.json`.
 */
export default {
  'admin.rail.apiKeys': 'API keys',

  // API keys, gateway keys, MCP clients and the consent page (v0.6, version P2)
  'admin.connect.sub':
    'Keys and clients that let scripts, other apps and AI assistants work with the product, within the same rules as this console.',
  'admin.connect.tabs.api': 'API keys',
  'admin.connect.tabs.gateway': 'Gateway keys',
  'admin.connect.tabs.clients': 'MCP clients',
  'admin.connect.about.api':
    'An API key acts as the operator it belongs to, with only the roles it was given, on the routes the product offers to machines. Its actions wait in AI drafts as their dials say.',
  'admin.connect.about.gateway':
    "A gateway key reaches only the AI gateway, as OpenAI's API does, and nothing else. Its calls count under this month's spend.",
  'admin.connect.about.clients':
    'An MCP client, such as Claude, signs in as a person who approves it. Only clients registered here can ask.',
  'admin.connect.new.api': 'New API key',
  'admin.connect.new.gateway': 'New gateway key',
  'admin.connect.new.clients': 'Register a client',
  'admin.connect.cols.key': 'Key',
  'admin.connect.cols.belongs': 'Belongs to',
  'admin.connect.cols.status': 'Works now',
  'admin.connect.cols.dates': 'Dates',
  'admin.connect.cols.spend': 'Spend this month',
  'admin.connect.cols.revoke': 'Revoke',
  'admin.connect.cols.client': 'Client',
  'admin.connect.cols.returns': 'Returns to',
  'admin.connect.cols.registered': 'Registered by',
  'admin.connect.status.active': 'Works',
  'admin.connect.status.expired': 'Expired',
  'admin.connect.status.revoked': 'Revoked',
  'admin.connect.formerOperator': 'No longer an operator',
  'admin.connect.expiresAt': 'Lasts until {date}',
  'admin.connect.expiredAt': 'Expired {date}',
  'admin.connect.revokedAt': 'Revoked {date}',
  'admin.connect.lastUsed': 'Last used {date}',
  'admin.connect.neverUsed': 'Never used',
  'admin.connect.grants':
    '{count, plural, =0 {Acting for no one now} one {Acting for # person} other {Acting for # people}}',
  'admin.connect.revoke': 'Revoke',
  'admin.connect.revokeNamed': 'Revoke {name}',
  'admin.connect.empty.api': 'No API keys yet.',
  'admin.connect.empty.gateway': 'No gateway keys yet.',
  'admin.connect.empty.clients': 'No MCP clients registered yet.',
  'admin.connect.sheet.continue': 'Continue',
  'admin.connect.sheet.about.api':
    'For a script or a tool you run. It can never do more than the roles you give it, and stops if its operator loses them.',
  'admin.connect.sheet.about.gateway':
    "For an app that calls AI through this product's gateway, as it would OpenAI's API.",
  'admin.connect.sheet.about.clients':
    'For an AI assistant that connects over MCP. Each person who uses it signs in and approves it themselves.',
  'admin.connect.sheet.name': 'Name',
  'admin.connect.sheet.nameHelp': 'What uses it, so you can tell keys apart later.',
  'admin.connect.sheet.roles': 'Roles',
  'admin.connect.sheet.rolesHelp': 'Only roles you hold. Give the fewest it needs.',
  'admin.connect.sheet.lasts': 'Lasts',
  'admin.connect.sheet.days': '{count, plural, =365 {1 year} one {# day} other {# days}}',
  'admin.connect.sheet.clientName': "Client's name",
  'admin.connect.sheet.clientNameHelp': 'People see it on the page where they approve it.',
  'admin.connect.sheet.redirects': 'Return addresses',
  'admin.connect.sheet.redirectsHelp':
    'Where the client gets people back after they approve, one address a line, exactly as the client gives them.',
  'admin.connect.sheet.audience': 'Who it acts for',
  'admin.connect.sheet.audience.operators': 'Staff, in this console',
  'admin.connect.sheet.audience.members': 'Members, in the app',
  'admin.connect.sheet.audienceHelp':
    'Members allow it in the app, for one of their accounts at a time, and it does only what they can do there.',
  'admin.connect.confirm.create.api': 'Make the API key {name}?',
  'admin.connect.confirm.create.gateway': 'Make the gateway key {name}?',
  'admin.connect.confirm.roles': 'It acts as you, with these roles only: {roles}.',
  'admin.connect.confirm.gatewayOnly':
    "It reaches only the AI gateway, and its calls are spent from this product's AI budget.",
  'admin.connect.confirm.lasts':
    '{count, plural, =365 {It works for 1 year.} one {It works for # day.} other {It works for # days.}}',
  'admin.connect.confirm.shownOnce':
    'The key is shown once, on this page. After that only its first characters are.',
  'admin.connect.confirm.createUndo': 'Revoke it here at any time: it stops at once.',
  'admin.connect.confirm.createOk': 'Make the key',
  'admin.connect.confirm.createDone': '{name} is made. Copy it now.',
  'admin.connect.confirm.register': 'Register {name}?',
  'admin.connect.confirm.registerSignIn':
    'People can connect it to the product: each one signs in and approves it, and it acts as them.',
  'admin.connect.confirm.registerReturns':
    '{count, plural, one {It may return people to # address.} other {It may return people to # addresses.}}',
  'admin.connect.confirm.shownOnceClient': 'Its secret is shown once, on this page.',
  'admin.connect.confirm.registerUndo': 'Revoke it here at any time: no one can use it after that.',
  'admin.connect.confirm.registerOk': 'Register',
  'admin.connect.confirm.registerDone': '{name} is registered. Copy its secret now.',
  'admin.connect.confirm.revoke': 'Revoke {name}?',
  'admin.connect.confirm.revokeNext': 'Its next request is refused, at once.',
  'admin.connect.confirm.revokeStops.api':
    'Whatever uses it stops working until it gets a new key.',
  'admin.connect.confirm.revokeStops.gateway':
    'Apps calling the gateway with it stop getting answers until they get a new key.',
  'admin.connect.confirm.revokeUndo':
    "A revoked key can't work again: make a new one if it's still needed.",
  'admin.connect.confirm.revokeClientSignIn': 'No one can connect {name} any more.',
  'admin.connect.confirm.revokeClientGrants':
    '{count, plural, =0 {It acts for no one now, so nothing else stops.} one {The person it acts for loses it at once.} other {The # people it acts for lose it at once.}}',
  'admin.connect.confirm.revokeClientUndo':
    "A revoked client can't work again: register it again if it's still needed.",
  'admin.connect.confirm.revokeDone': '{name} is revoked.',
  'admin.connect.once.title.api': 'Copy the key {name} now',
  'admin.connect.once.title.gateway': 'Copy the gateway key {name} now',
  'admin.connect.once.title.client': 'Copy the secret for {name} now',
  'admin.connect.once.help.api':
    "You won't see it again: it's kept only as a hash. If it's lost, revoke it and make a new one. Send it as the x-api-key header.",
  'admin.connect.once.help.gateway':
    "You won't see it again: it's kept only as a hash. If it's lost, revoke it and make a new one. Send it as a bearer token, as OpenAI clients do.",
  'admin.connect.once.help.client':
    "You won't see the secret again: it's kept encrypted. Give it to the client with its client ID.",
  'admin.connect.once.use.api': 'It works until {date}.',
  'admin.connect.once.use.gateway':
    'It works until {date}. Point an OpenAI client at the base URL with this key.',
  'admin.connect.once.clientId': 'Client ID',
  'admin.connect.once.baseUrl': 'Base URL',
  'admin.connect.once.copy': 'Copy',
  'admin.connect.once.done': "I've copied it",
  'admin.consent.title': 'Allow {client} to act as you in {product}?',
  'admin.consent.as': "You're signed in as {name} ({email}), with these roles: {roles}.",
  'admin.consent.reads':
    "It can read what your roles allow and the product offers to machines, such as the inbox's subjects and service status.",
  'admin.consent.actions':
    "When it asks to take an action, the action's dial decides: it is refused, or it waits in AI drafts for a person.",
  'admin.consent.never': 'It never receives personal data the product keeps from machines.',
  'admin.consent.lasts':
    'Access lasts an hour at a time and renews for up to 30 days. You can revoke it any time in Admin › API keys.',
  'admin.consent.returns': 'After you answer, you go back to',
  'admin.consent.allow': 'Allow',
  'admin.consent.deny': 'Deny',
  'admin.consent.notYou': 'Not {name}?',
  'admin.consent.signOut': 'Sign out',
  'admin.consent.brokenTitle': "This link doesn't work",
  'admin.consent.brokenBody':
    "The client asking isn't registered, was revoked, or the link was changed on the way. Ask whoever set it up to check it in Admin › API keys.",
  'admin.consent.console': 'Go to the console',
  'admin.consent.signInAgain':
    'To allow it, sign in again with your password and authenticator app: sign out, then sign in.',
  'admin.connect.status.inactive': 'Stopped',
  'admin.connect.inactiveWhy.api': 'Its operator no longer holds its roles',
  'admin.connect.inactiveWhy.gateway': 'Its operator is no longer an Owner',
} satisfies Record<string, string>;
