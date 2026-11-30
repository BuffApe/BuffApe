/** Connect strings: the English source. */
export default {
  'connect.actions.create_key': 'Create an API or AI gateway key',
  'connect.actions.revoke_key': 'Revoke an API or AI gateway key',
  'connect.actions.create_client': 'Register an AI client',
  'connect.actions.revoke_client': 'Revoke an AI client',
  'connect.actions.revoke_my_ai_client': 'Disconnect your AI client',
  'connect.actions.create_my_key': 'Create your API key',
  'connect.actions.revoke_my_key': 'Revoke your API key',
  'connect.actions.approve_my_ask': 'Approve your waiting action',
  'connect.actions.decline_my_ask': 'Decline your waiting action',
  'connect.errors.webhookDeliveryFailed': 'Webhook delivery failed',
  'connect.errors.httpsRequired': 'Webhook delivery to {host} refused: HTTPS is required.',
  'connect.errors.publicAddressRequired':
    'Webhook delivery to {host} refused: the address must be public (loopback only for development HTTP).',
  'connect.errors.urlCredentials':
    'Webhook delivery to {host} refused: URL credentials are forbidden.',
  'connect.errors.apiKeyInvalid':
    "This key doesn't work here. It may be revoked or expired, or be for another part of the API.",
  'connect.errors.tokenInvalid':
    'This sign-in has ended or was revoked. Connect the app again from its settings.',
} satisfies Record<string, string>;
