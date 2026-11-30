export default {
  'intake.question': '¿Con qué frecuencia harías un pedido?',
  'intake.frequency.weekly': 'Cada semana',
  'intake.frequency.monthly': 'Cada mes',
  'intake.frequency.rarely': 'Rara vez',
  'intake.consent.email': 'Correos sobre ofertas del formulario inicial',
  'intake.consent.title': 'Consentimiento para recibir correos',
  'intake.consent.body':
    'Acepto recibir ofertas por correo según mis respuestas del formulario. Puedo retirar este consentimiento en cualquier momento.',
  'intake.actions.email_members': 'Enviar correos a quienes respondieron',
  'intake.effects.email':
    'Envía correos solo a miembros actuales que respondieron, dieron su propio consentimiento y permiten estos mensajes. Un correo enviado no se puede recuperar.',
  'intake.campaign.label': 'Ofertas del formulario por correo',
  'intake.example.question':
    'Envía un correo a quienes respondieron cada semana en el formulario y aceptaron recibir correos. Propón una campaña según sus respuestas. Lee primero las respuestas y el descubrimiento y prepara un solo paso de correo para mi aprobación.',
  'intake.example.answer':
    'Quienes respondieron cada semana buscan pedidos regulares. Propongo una campaña de invitación a pedidos semanales, con un correo a quienes dieron su consentimiento. Revisa el texto y los destinatarios y aprueba una vez.',
  'intake.example.title': 'Invitar a pedidos semanales',
  'intake.example.summary':
    'Invitar a quienes respondieron cada semana y aceptaron recibir correos.',
  'intake.example.subject': '¿Te vendría bien un pedido semanal?',
  'intake.example.message':
    'Nos dijiste que harías pedidos cada semana. ¿Te gustaría probar un pedido semanal? Responde para contarnos qué te vendría bien.',
  'intake.eval.liveRequired':
    'La evaluación en vivo requiere APE_AI_MODE=live y APE_ALLOW_LIVE_AI=1.',
  'intake.eval.answer': 'Respuesta',
  'intake.eval.plan': 'Plan',
  'intake.eval.reached': 'Destinatarios alcanzados',
  'intake.eval.pass':
    'PASS: se leyeron las respuestas y el consentimiento; una aprobación envió un correo a cada destinatario semanal que aceptó, con su registro de auditoría.',
  'intake.eval.fail': 'FAIL: el ejemplo no cumplió las comprobaciones de resultados.',
} satisfies Record<string, string>;
