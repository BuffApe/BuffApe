import type en from './words.en.ts';
export default {
  'fu36.drawn': 'Boceto · solo decisiones de ejemplo',
  'fu36.title': '¿Cuánto quieres participar?',
  'fu36.intro':
    'Elige cómo trabaja tu agente durante el desarrollo. La publicación sigue esperando tu aprobación.',
  'fu36.choices': 'Nivel de desarrollo',
  'fu36.level.auto': 'Piloto automático',
  'fu36.level.guide': 'Tú conduces',
  'fu36.level.review': 'Revisión',
  'fu36.level.lead': 'Tú lideras',
  'fu36.description.auto':
    'Tu agente toma decisiones antes de producción y te muestra lo que eligió. Responde las preguntas de la idea, elige y aprueba Marca y Prototipo, y el estudio guarda cada paso. Los cambios terminados se integran tras pasar las comprobaciones. Puedes cambiar una decisión o revertir una integración.',
  'fu36.description.guide':
    'Tu agente propone cada paso y espera tu aprobación. Usa Elige por mí para delegar una decisión.',
  'fu36.description.review': 'Tu agente completa un paso entero y espera a que lo apruebes.',
  'fu36.description.lead': 'Tú lideras. Tu agente solo redacta lo que le pides.',
  'fu36.proposed': 'Nivel seleccionado',
  'fu36.committed': 'Nivel guardado',
  'fu36.effective': 'En vigor ahora',
  'fu36.status.idle': 'Este nivel está guardado.',
  'fu36.status.pending': 'Guardando tu elección de nivel…',
  'fu36.status.saved': 'Nivel guardado. Tu elección quedó registrada.',
  'fu36.status.refused':
    'El nivel no se guardó. La comprobación de ejemplo rechazó el registro. Reinténtalo cuando pase la comprobación.',
  'fu36.scope': 'Este guardado solo incluye tu elección de nivel. Los demás cambios quedan fuera.',
  'fu36.upgrade':
    'Una mayor autonomía espera un registro correcto. El nivel guardado sigue en vigor hasta entonces.',
  'fu36.downgrade':
    'Cuando eliges menos autonomía, se aplica de inmediato, aunque falle el guardado. El nivel anterior permanece en el historial hasta registrar la elección.',
  'fu36.hold': 'Espera este guardado antes de elegir otro nivel.',
  'fu36.retry': 'Reintentar guardar el nivel',
  'fu36.design': 'Antes de producción',
  'fu36.brand': 'Marca',
  'fu36.prototype': 'Prototipo',
  'fu36.agentSeal': 'Autopilot puede aprobar esto',
  'fu36.personSeal': 'Tú apruebas',
  'fu36.design.auto':
    'Tu agente puede elegir y aprobar este paso por ti. Su decisión identifica al agente y a la persona que representa. Puedes cambiarla.',
  'fu36.design.guide':
    'Tu agente propone una opción y espera tu aprobación. Elige por mí delega solo esta decisión.',
  'fu36.design.review': 'Tu agente completa el paso y espera tu aprobación.',
  'fu36.design.lead':
    'Tu agente solo redacta cuando se lo pides. Tú eliges y apruebas el resultado.',
  'fu36.named':
    'Una regla de aprobación con personas designadas sigue necesitando a esas personas. El nivel no concede sus permisos ni sustituye sus firmas.',
  'fu36.personOnly': 'En todos los niveles',
  'fu36.release': 'Publicación y despliegue',
  'fu36.money': 'Dinero',
  'fu36.people': 'Aprobaciones de personas designadas',
  'fu36.only': 'Solo una persona',
  'fu36.boundary':
    'La publicación, el despliegue, el dinero y las acciones en producción esperan a una persona con los permisos necesarios. Un nivel no concede permisos.',
  'fu36.mock': 'Controles del boceto · sin guardados ni aprobaciones reales',
  'fu36.finish': 'Simular registro correcto',
  'fu36.refuse': 'Simular registro rechazado',
  'fu36.next': 'Siguiente acción de ejemplo',
  'fu36.progress': 'Acción de ejemplo {at} de {total}',
  'fu36.play.upgrade': 'Reproducir: aumentar autonomía',
  'fu36.play.refusal': 'Reproducir: rechazo y reintento',
  'fu36.play.downgrade': 'Reproducir: reducción inmediata',
  'fu36.state.auto': 'Piloto automático guardado',
  'fu36.state.guide': 'Tú conduces guardado',
  'fu36.state.review': 'Revisión guardada',
  'fu36.state.lead': 'Tú lideras guardado',
  'fu36.state.upgrade': 'Aumento pendiente',
  'fu36.state.saved': 'Aumento guardado',
  'fu36.state.refused': 'Aumento rechazado',
  'fu36.state.downgrade': 'Reducción pendiente',
  'fu36.state.downgradeRefused': 'Reducción rechazada',
} satisfies Record<keyof typeof en, string>;
