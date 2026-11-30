/** Notifications strings: the English source. */
export default {
  'notifications.serviceTest.subject': 'A test email from {product}',
  'notifications.serviceTest.body':
    "This is a test from {product}'s email service. It arrived, so email is working.",
  // Why SMTP's settings can't send here: each names the field, never a value
  'notifications.smtp.refused.port': 'The port must be a whole number from 1 to 65535.',
  'notifications.smtp.refused.security': 'Choose the security: TLS, STARTTLS or none.',
  'notifications.smtp.refused.login': 'Set both the user and the password, or neither.',
  'notifications.smtp.refused.plain':
    'With no security, SMTP sends only outside production: choose TLS or STARTTLS.',
  // Why Amazon SES's settings can't send here: each names the field, never a value
  'notifications.ses.refused.region': 'The region must be an AWS region name, like us-east-1.',
  'notifications.ses.refused.accessKeyId':
    'The access key ID must be 16 to 128 letters and digits.',
  'notifications.ses.refused.configurationSet':
    'The configuration set name must be 1 to 64 letters, digits, hyphens or underscores.',
  'notifications.ses.refused.topicArn':
    'The SNS topic ARN must look like arn:aws:sns:us-east-1:123456789012:name.',
  'notifications.sns.unavailable':
    'The message could not be checked just now. Send it again in a moment.',
  'notifications.ses.refused.from': 'The from address must be one email address.',
  // Inbound mail: why its settings can't be used (each names the field), and what a sender is told
  'notifications.inbound.refused.source': 'Choose a source: Amazon SES or a provider’s post.',
  'notifications.inbound.refused.topicArn':
    'The Amazon SES source needs the SNS topic ARN, like arn:aws:sns:us-east-1:123456789012:name.',
  'notifications.inbound.refused.sharedSecret':
    'The post source needs a shared secret of at least 24 characters.',
  'notifications.inbound.refused': 'This mail was not accepted.',
  'notifications.inbound.unavailable': 'The mail could not be handled just now. Send it again.',
  // Domain identities at Amazon SES (createDomainIdentity, checkDomainIdentity): never SES's own words
  'notifications.ses.identity.off': 'Amazon SES is not the email service that is on.',
  'notifications.ses.identity.account': 'The account must be an account ID.',
  'notifications.ses.identity.domain':
    'The domain must be a name like mail.example.com: lower-case letters, digits and hyphens, with no dot at the end and no accents.',
  'notifications.ses.identity.own':
    'This is the domain the email service sends from. It cannot be set up here.',
  'notifications.ses.identity.mailFrom':
    'The MAIL FROM name must be one word of letters, digits and hyphens, like bounce.',
  'notifications.ses.identity.taken':
    'This domain is already set up at Amazon SES, under another account or by other means.',
  'notifications.ses.identity.overlap':
    'This domain is the same as, or a part of, or under a domain that is already set up at Amazon SES for another account or by other means.',
  'notifications.ses.identity.verified':
    'A verified domain cannot be removed here, because mail may be sending from it.',
  'notifications.ses.identity.tooMany':
    'This AWS account has too many identities at Amazon SES to check that this domain is free. Remove the ones that are not used, then try again.',
  'notifications.ses.identity.quota':
    'Amazon SES has reached its limit on tenants or identities for this AWS account. Its owner can ask AWS to raise it.',
  'notifications.ses.identity.limit': 'This account has set up as many domains as it may.',
  'notifications.ses.identity.notFound': 'This domain has not been set up for this account.',
  'notifications.ses.identity.unexpected': 'Amazon SES answered with something unexpected.',
  'notifications.ses.identity.failed':
    'Amazon SES could not do this just now. Try again in a moment, or check the keys in Admin › Services.',
  'notifications.ask.title': '{by} asks first',
  'notifications.ask.body': '{by} wants to: {action}. Approve or decline it here.',
} satisfies Record<string, string>;
