/**
 * Messages strings (core, `notifications`): what was sent to an account, by email, push and the
 * in-app list. The English source; Spanish is in `messages.es.json`.
 */
export default {
  'admin.people.tabs.messages': 'Messages',
  'admin.messages.sub':
    "Every message sent to this account's members and devices, one row per channel, newest first.",
  'admin.messages.listLabel': 'Delivery log',
  'admin.messages.cols.message': 'Message',
  'admin.messages.cols.channel': 'Channel',
  'admin.messages.cols.to': 'To',
  'admin.messages.cols.sent': 'Sent',
  'admin.messages.cols.outcome': 'What happened',
  'admin.messages.noCopy': 'No copy kept',
  'admin.messages.channel.email': 'Email',
  'admin.messages.channel.push': 'Push',
  'admin.messages.channel.in-app': 'In the app',
  'admin.messages.status.queued': 'Waiting to send',
  'admin.messages.status.sent': 'Sent',
  'admin.messages.status.delivered': 'Delivered',
  'admin.messages.status.bounced': 'Bounced',
  'admin.messages.status.failed': 'Failed',
  'admin.messages.status.held': 'Held for quiet hours',
  'admin.messages.status.no-service': 'Not sent',
  'admin.messages.heldUntil': 'Sends on {date}',
  'admin.messages.noServiceWhy': 'No service for this channel is on (Admin › Services).',
  'admin.messages.empty': 'Nothing has been sent to this account yet.',
} satisfies Record<string, string>;
