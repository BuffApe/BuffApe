export const es = {
  'ui.merge.publicationLock': 'No se pudo liberar el bloqueo de publicación de Autopilot.',
  'ui.merge.signIn': 'La autoridad de integración del anfitrión requiere signIn.',
  'ui.merge.identity':
    'La integración requiere la identidad verificada de quien envía y su permiso de construcción.',
  'ui.merge.config':
    'La configuración de integración del anfitrión entra en conflicto o su tiempo límite no es un entero de 1 a 30000 milisegundos.',
  'ui.merge.stopped':
    'La última integración de este cambio terminó sin respuesta (el estudio se detuvo). Vuelve a integrar.',
  'ui.merge.pending': 'Esperando a que el anfitrión integre el cambio.',
  'ui.merge.since':
    'Esperando a que el anfitrión integre el cambio. Solicitado {at}, hace {hours, plural, =0 {{minutes, plural, one {# minuto} other {# minutos}}} one {# hora} other {# horas}}.',
  'ui.merge.settleRefused':
    'El anfitrión no pudo resolver esta solicitud de integración. Motivo: {code}.',
  'ui.merge.settleHeld':
    'Las integraciones de Autopilot están en pausa, así que el anfitrión no pudo resolver esta solicitud.',
  'ui.merge.withdrawn':
    'Se retiró la solicitud de integración. El cambio se puede volver a integrar.',
  'ui.merge.notWithdrawn':
    'No hay ninguna solicitud de integración que retirar, o main ya contiene el cambio.',
  'ui.merge.refused': 'El anfitrión no integró este cambio. Motivo: {code}.',
  'ui.merge.error':
    'No se pudo confirmar la integración del anfitrión. Revisa el resultado antes de continuar.',
  'ui.merge.timeout': 'El anfitrión no respondió a tiempo. Revisa el resultado antes de continuar.',
  'ui.merge.invalid': 'El anfitrión devolvió una respuesta de integración inválida.',
  'ui.merge.changed':
    'El artefacto de integración verificado cambió. Revisa el cambio antes de continuar.',
  'ui.merge.unobserved':
    'El anfitrión indicó una integración, pero no se ha observado que main contenga este cambio.',
  'ui.merge.record':
    'No se pudo guardar el resultado de pedírselo al anfitrión. Revisa el cambio; se puede volver a pedir tras una breve espera.',
  'ui.merge.observed': 'El anfitrión integró {head}.',
  'ui.merge.merged': 'El anfitrión integró {head}. Recibo: {receipt}',
};
