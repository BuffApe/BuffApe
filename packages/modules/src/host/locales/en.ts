/** The host's path strings: the English source. */
export default {
  'host.actions.read_settings': "Read the host service's settings",
  'host.actions.propose_settings': "Change the host service's settings",
  'host.effects.plain': '{service}.{field} was {was}, becomes {value}.',
  'host.effects.plainNew': '{service}.{field} was not set, becomes {value}.',
  'host.effects.reference': "{service}.{field} uses the host's secret {ref}.",
  'host.effects.secretMoves':
    'The saved {service}.{field} stays, and will be sent to the new server {server}.',
  'host.effects.secretMovesUnencrypted':
    'The saved {service}.{field} stays, and will be sent to the new server {server} without encryption.',
  'host.effects.secretMovesSettings':
    'The saved {service}.{field} stays, and will be sent with the new settings.',
  'host.effects.secretMovesSettingsUnencrypted':
    'The saved {service}.{field} stays, and will be sent with the new settings, without encryption.',
  'host.errors.keyInvalid': "This host key doesn't work here.",
  'host.errors.fieldClosed': 'The host may not read or change {field}.',
  'host.errors.secretLiteral':
    "Propose {field} as a reference to the host's secret, never its value.",
  'host.errors.referencePlain': '{field} is not a secret: propose its value, not a reference.',
  'host.errors.valueUnsafe':
    '{field} holds a control, direction or invisible character: propose it without one.',
  'host.errors.nothingProposed': 'Propose at least one field.',
};
