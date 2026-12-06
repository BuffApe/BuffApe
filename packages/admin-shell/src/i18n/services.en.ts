/**
 * Services strings (core, in `ops`): Admin › Services, where the Owner turns on the providers that
 * send email and push. The English source; Spanish is in `services.es.json`.
 */
export default {
  'admin.rail.services': 'Services',

  // The list
  'admin.services.listSub':
    'The providers that send email and push, receive mail, and those people sign in with. Only the Owner sees this page; every change is recorded.',
  'admin.services.channel.email': 'Email',
  'admin.services.channel.push': 'Push',
  'admin.services.cols.service': 'Service',
  'admin.services.cols.status': 'Status',
  'admin.services.cols.test': 'Last test',
  'admin.services.cols.action': 'Open',
  'admin.services.open': 'Open',
  'admin.services.openNamed': 'Open {service}',
  'admin.services.setUp': 'Set up',
  'admin.services.setUpNamed': 'Set up {service}',
  'admin.services.noneOn.title.email': 'No email service is on',
  'admin.services.noneOn.title.push': 'No push service is on',
  'admin.services.noneOn.production.email':
    'Every email fails until a service is on, and its row in the delivery log says so.',
  'admin.services.noneOn.production.push':
    'Every push message fails until a service is on, and its row in the delivery log says so.',
  'admin.services.noneOn.development.email':
    'In development, emails are written to the outbox instead: read them at /dev/emails.',
  'admin.services.noneOn.development.push':
    'In development, push messages are written to fake push instead: read them at /dev/push.',

  // Status: from the last test. Untested never reads as passing.
  'admin.services.status.off': 'Off',
  'admin.services.status.untested': 'On, not tested yet',
  'admin.services.status.passed': 'On, test passed',
  'admin.services.status.failed': 'On, test failed',
  'admin.services.test.never': 'Never tested',
  'admin.services.test.passedAt': 'Passed {date}',
  'admin.services.test.failedAt': 'Failed {date}',

  // A service's page
  'admin.services.back': 'All services',
  'admin.services.sub.email': 'Email · sends the product’s emails while it’s on.',
  'admin.services.sub.push': 'Push · sends push messages to the devices whose kind it serves.',
  'admin.services.banner.off': 'Off: nothing is sent through {service}.',
  'admin.services.banner.untested': 'On, not tested yet',
  'admin.services.banner.untestedBody':
    'Send a test to check it works. Until one passes, it isn’t known to work.',
  'admin.services.banner.passed': 'Test passed {date}',
  'admin.services.banner.failed': 'Test failed {date}',
  'admin.services.banner.failedBody': 'What {service} said:',
  'admin.services.banner.offPassed': 'Its last test passed {date}.',
  'admin.services.banner.offFailed': 'Its last test failed {date}.',
  'admin.services.banner.testing': 'Sending a test…',
  'admin.services.settings': 'Settings',
  'admin.services.optional': 'Optional',
  'admin.services.generated': 'Made by the service when it’s first turned on or tested.',
  'admin.services.choose': 'Choose…',
  'admin.services.secret.set': 'Set',
  'admin.services.secret.notSet': 'Not set',
  'admin.services.secret.setHelp': 'Stored encrypted. It’s never shown; a new value replaces it.',
  'admin.services.secret.notSetHelp': 'Stored encrypted once saved, and never shown again.',
  'admin.services.secret.replace': 'Replace',
  'admin.services.secret.replaceNamed': 'Replace {field}',
  'admin.services.secret.add': 'Set',
  'admin.services.secret.addNamed': 'Set {field}',
  'admin.services.secret.keep': 'Keep the one set',
  'admin.services.secret.newHelp': 'The new value replaces the one set when you save.',
  'admin.services.save': 'Save changes',
  'admin.services.unsaved': 'Unsaved changes',
  'admin.services.saved': 'Saved. Send a test to check it works with them.',
  'admin.services.notFound': 'No service by that name is used by the features that are on.',
  'admin.services.missing': 'Set {fields} to turn it on.',
  'admin.services.turnOn': 'Turn on',
  'admin.services.turnOff': 'Turn off',
  'admin.services.test': 'Send a test',
  'admin.services.testTitle': 'The test',
  'admin.services.testAbout.email':
    'Sends an email to your own address through {service}. Its result becomes the status.',
  'admin.services.testAbout.push':
    'Sends a push message to your own devices of its kind; with none, it checks the credentials alone. Its result becomes the status.',
  'admin.services.factsTitle': 'About',
  'admin.services.facts.status': 'Status',
  'admin.services.facts.test': 'Last test',
  'admin.services.facts.changed': 'Last change',
  'admin.services.facts.neverChanged': 'Never changed',
  'admin.services.facts.gone': 'Someone who is no longer an operator',

  // Asking first
  'admin.services.confirm.onTitle': 'Turn on {service}?',
  'admin.services.confirm.onEmail': 'Every email goes through {service}, from the next one.',
  'admin.services.confirm.onPush': 'Push messages for its devices go through {service}.',
  'admin.services.confirm.notPassed':
    'It hasn’t passed a test yet: send one once it’s on to check it works.',
  'admin.services.confirm.reach': 'Every server follows within about 5 seconds.',
  'admin.services.confirm.onUndo': 'Turn it off at any time.',
  'admin.services.confirm.onDone': '{service} is on.',
  'admin.services.confirm.offTitle': 'Turn off {service}?',
  'admin.services.confirm.offStops':
    'Nothing is sent through {service}; each message it would have sent is logged as not sent.',
  'admin.services.confirm.aloneProduction.email':
    'No other email service is on, so every email fails until one is.',
  'admin.services.confirm.aloneProduction.push':
    'No other push service is on, so every push message fails until one is.',
  'admin.services.confirm.aloneDevelopment.email':
    'No other email service is on: in development, emails go to the outbox.',
  'admin.services.confirm.aloneDevelopment.push':
    'No other push service is on: in development, push messages go to fake push.',
  'admin.services.confirm.offUndo': 'Turn it back on at any time; its settings are kept.',
  'admin.services.confirm.offDone': '{service} is off.',

  // The services v0.5 registers, and their fields (the manifests name these keys)
  'admin.services.names.resend': 'Resend',
  'admin.services.names.fcm': 'Firebase Cloud Messaging (Android)',
  'admin.services.names.apns': 'Apple Push Notification service (iPhone and iPad)',
  'admin.services.names.web': 'Web push (browsers)',
  'admin.services.fields.resend.from': 'From address',
  'admin.services.fields.resend.apiKey': 'API key',
  'admin.services.fields.resend.webhookSecret': 'Webhook signing secret',
  'admin.services.names.smtp': 'SMTP',
  'admin.services.notes.smtp': 'SMTP reports no deliveries or bounces: its emails stay sent.',
  'admin.services.fields.smtp.host': 'Server (host name)',
  'admin.services.fields.smtp.port': 'Port',
  'admin.services.fields.smtp.security': 'Security',
  'admin.services.fields.smtp.security.tls': 'TLS from the start (usually port 465)',
  'admin.services.fields.smtp.security.starttls': 'STARTTLS, required (usually port 587)',
  'admin.services.fields.smtp.security.none': 'None: sent in the clear (never in production)',
  'admin.services.fields.smtp.user': 'User',
  'admin.services.fields.smtp.password': 'Password',
  'admin.services.fields.smtp.from': 'From address',
  'admin.services.fields.smtp.replyTo': 'Reply-to address',
  'admin.services.names.ses': 'Amazon SES',
  'admin.services.notes.ses':
    'The access key needs the IAM action ses:SendEmail, and ses:ListEmailIdentities to send as an address on another domain. A mail may be sent as another address only on a domain verified at Amazon SES. To hear about deliveries, bounces and complaints, publish SES’s events to an SNS topic, set the topic’s ARN here first (nothing is accepted until it is set, and a confirmation that arrives before it gets no answer and must be requested again), then subscribe this server’s address followed by /v1/webhooks/ses to the topic. Allow sns:Publish on the topic only to SES (a condition on aws:SourceAccount), since anyone who may publish produces messages that pass the signature check; use SignatureVersion 2 on the topic and leave raw message delivery off. To give each account its own sending tenant (a mail sent with an account), also allow ses:CreateTenant, ses:GetTenant and ses:CreateTenantResourceAssociation, and verify the from address’s domain as a domain identity, not only the address. To set up and check a domain for an account, also allow ses:CreateEmailIdentity, ses:GetEmailIdentity, ses:DeleteEmailIdentity, ses:PutEmailIdentityMailFromAttributes and ses:ListTenantResources. To have events name their account, publish the events through the configuration set named here (an event destination to the SNS topic): the bc-account tag then reaches each event. The from address’s domain must be a domain identity at SES (not only the address) for tenants to send from it, and the account’s domain identities are set up by an Owner through the product.',
  'admin.services.fields.ses.region': 'AWS region (like us-east-1)',
  'admin.services.fields.ses.accessKeyId': 'Access key ID',
  'admin.services.fields.ses.secretAccessKey': 'Secret access key',
  'admin.services.fields.ses.configurationSet': 'Configuration set (optional)',
  'admin.services.fields.ses.from': 'From address',
  'admin.services.fields.ses.topicArn': 'SNS topic ARN for delivery events (optional)',
  'admin.services.takenBy':
    'Turn off {service} first: this channel sends through one service at a time.',
  'admin.services.fields.fcm.projectId': 'Firebase project ID',
  'admin.services.fields.fcm.serviceAccount': 'Service account key (JSON)',
  'admin.services.fields.fcm.webApiKey': 'Web API key (for browsers)',
  'admin.services.fields.fcm.webAppId': 'Web app ID (for browsers)',
  'admin.services.fields.fcm.messagingSenderId': 'Messaging sender ID (for browsers)',
  'admin.services.fields.fcm.vapidKey': 'Web Push certificate public key (for browsers)',
  'admin.services.fields.apns.keyId': 'Key ID',
  'admin.services.fields.apns.teamId': 'Team ID',
  'admin.services.fields.apns.bundleId': 'App bundle ID',
  'admin.services.fields.apns.privateKey': 'Private key (.p8)',
  'admin.services.fields.apns.environment':
    'Environment (production, or sandbox for development builds; production when empty)',
  'admin.services.fields.web.subject': 'Contact (mailto: or https: address)',
  'admin.services.fields.web.publicKey': 'Public key',
  'admin.services.fields.web.privateKey': 'Private key',

  // Sign-in with Apple and Google (E2): what the Owner turns on for the app's sign-in
  'admin.services.channel.sign-in': 'Sign-in',
  'admin.services.noneOn.title.sign-in': 'Only email and password',
  'admin.services.noneOn.production.sign-in':
    'People sign up and sign in with their email and a password. Turn on Apple, then Google, to offer them too.',
  'admin.services.noneOn.development.sign-in':
    'People sign up and sign in with their email and a password. Turn on Apple, then Google, to offer them too.',
  'admin.services.sub.sign-in': 'Sign-in · offered on the app’s sign-in and sign-up while it’s on.',
  'admin.services.testAbout.sign-in':
    'Checks that {service} accepts these settings, without signing anyone in. Its result becomes the status.',
  'admin.services.confirm.onSignIn':
    'The app’s sign-in and sign-up offer “Continue with {service}”, from the next time they open.',
  'admin.services.confirm.aloneProduction.sign-in':
    'People who signed up with it sign in with their email instead: a code by email sets their password.',
  'admin.services.confirm.aloneDevelopment.sign-in':
    'People who signed up with it sign in with their email instead: a code by email sets their password.',
  'admin.services.needsFirst':
    'Turn on {service} first: Google is offered only beside Apple, as Apple’s App Store rules ask.',
  'admin.services.names.apple': 'Sign in with Apple',
  'admin.services.names.google': 'Sign in with Google',
  'admin.services.fields.apple.servicesId': 'Services ID',
  'admin.services.fields.apple.teamId': 'Team ID',
  'admin.services.fields.apple.keyId': 'Key ID',
  'admin.services.fields.apple.privateKey': 'Private key (.p8)',
  'admin.services.fields.google.clientId': 'Client ID',
  'admin.services.fields.google.clientSecret': 'Client secret',
  'admin.services.names.github': 'Sign in with GitHub',
  'admin.services.fields.github.clientId': 'Client ID',
  'admin.services.fields.github.clientSecret': 'Client secret',
  'admin.services.fields.github.scopes': 'More scopes (optional, e.g. repo)',

  // Inbound mail (the seam): one source, Amazon SES receiving or a provider's post
  'admin.services.channel.inbound': 'Inbound mail',
  'admin.services.noneOn.title.inbound': 'No mail is received',
  'admin.services.noneOn.production.inbound':
    'Mail sent to the product’s addresses is not received until a source is on. Nothing else is affected.',
  'admin.services.noneOn.development.inbound':
    'Mail sent to the product’s addresses is not received until a source is on. Nothing else is affected.',
  'admin.services.sub.inbound':
    'Inbound mail · hands each mail that arrives to the extension that answers it.',
  'admin.services.testAbout.inbound':
    'Checks these settings only: it cannot tell whether a provider is posting. The first mail that arrives is the proof.',
  'admin.services.confirm.onInbound':
    'Mail that arrives at this server is accepted and handed to the extension that answers it, from the next one.',
  'admin.services.confirm.aloneProduction.inbound':
    'Mail posted to this server is refused, and the provider decides whether to try again.',
  'admin.services.confirm.aloneDevelopment.inbound':
    'Mail posted to this server is refused, and the provider decides whether to try again.',
  'admin.services.names.inbound': 'Inbound mail',
  'admin.services.notes.inbound':
    'Choose one source. Amazon SES: set the SNS topic’s ARN, point an SES receipt rule’s SNS action at that topic (it must include the mail’s content), then subscribe this server’s address followed by /v1/inbound/ses to the topic; mail too large for SNS is refused. SNS tries a failing delivery only a few times in about a minute, so set the subscription’s delivery policy to retry for longer, or a mail can be lost while the extension that answers it is down. Post: for a relay you run (an email worker or a small script) that posts each raw message to this server’s address followed by /v1/inbound/post with the header x-inbound-secret set to the shared secret, the header x-inbound-to naming the envelope recipients (comma separated) and, if it knows them, x-inbound-spam and x-inbound-virus (pass or fail). Providers that post JSON or form data instead of the raw message are not supported. The secret goes in a header, never in the address. A mail is handed once to the extension that answers it and BuffCore keeps no copy.',
  'admin.services.fields.inbound.source': 'Source',
  'admin.services.fields.inbound.source.ses': 'Amazon SES receiving, through an SNS topic',
  'admin.services.fields.inbound.source.post':
    'A relay you run that posts the raw message to a web address',
  'admin.services.fields.inbound.topicArn': 'SNS topic ARN (Amazon SES source)',
  'admin.services.fields.inbound.sharedSecret':
    'Shared secret, at least 24 characters (post source)',
} satisfies Record<string, string>;
