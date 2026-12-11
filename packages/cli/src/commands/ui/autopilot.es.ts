export const es = {
  'auto.mergeHeld': 'Una persona ha pausado las integraciones de Autopilot.',
  'auto.mergeHoldUnavailable': 'No se pudo guardar la pausa de las integraciones de Autopilot.',
  'auto.mergePreviewUnavailable': 'La vista previa de la integración no está disponible.',
  'auto.mergeSubject': 'Merge {change}: {title}',
  'auto.mergeSubjectId': 'Merge {change}',
  'auto.turn': 'el turno de programación aún no ha terminado correctamente.',
  'auto.step.brief': 'el Resumen',
  'auto.step.plan': 'el Plan',
  'auto.step.brand': 'la Marca',
  'auto.step.journeys': 'los Recorridos',
  'auto.step.structure': 'la Estructura',
  'auto.step.prototype': 'el Prototipo',
  'auto.step.merge': 'la integración',
  'auto.alreadyMerged': 'este cambio ya está en main; no se hizo otra integración.',
  'auto.unsaved':
    '{count, plural, one {# archivo está sin guardar} other {# archivos están sin guardar}} en este cambio, así que no se integró nada. {count, plural, one {Guárdalo} other {Guárdalos}} primero.',
  'auto.mainDirty':
    'La copia de trabajo de main tiene {count, plural, one {# archivo sin guardar} other {# archivos sin guardar}}{paths}. La integración espera hasta que se {count, plural, one {guarde} other {guarden}}.',
  'auto.mainDirtyTimeout':
    'la copia de trabajo de main aún tiene {count, plural, one {# archivo sin guardar} other {# archivos sin guardar}} después de esperar para integrar.',
  'auto.noSavedWork': 'no hay nada que integrar: este cambio no tiene trabajo guardado.',
  'auto.nothingNew':
    'este cambio no tiene nada nuevo que integrar: si hay trabajo guardado, ya está en main.',
  'auto.prototypeWhy': 'Prototipo redactado por {agent}.',
  'auto.ask': 'El piloto automático necesita tu OK: {reason}',
  'auto.identity': 'se desconoce la persona de este turno.',
  'auto.right': 'tus permisos no incluyen {right}.',
  'auto.protection': 'no se pueden leer las rutas protegidas confirmadas.',
  'auto.protected':
    'este cambio afecta rutas protegidas ({files}); intégralo tú después de revisarlo.',
  'auto.more': '{count, number} más',
  'auto.screens':
    'esto puede cambiar si un cambio tiene pantallas ({files}), lo que decide si necesita la aprobación de su prototipo; revísalo y guárdalo tú.',
  'auto.record':
    'no se pueden leer o guardar las decisiones. Comprueba qué se guardó antes de continuar.',
  'auto.artifact': 'se desconoce el paso o su versión guardada del prototipo.',
  'auto.servers':
    'inicia el servidor de desarrollo desde Servidor de desarrollo y el piloto automático continúa.',
  'auto.snapshot':
    'no ha pasado una captura nueva del prototipo; comprueba su ejecución antes de continuar.',
  'auto.rule': 'esta aprobación nombra personas y necesita sus propias firmas.',
  'auto.saved':
    '{count, plural, =0 {Autopilot guardó {step}.} one {Autopilot guardó {step}. Aún necesita tu respuesta.} other {Autopilot guardó {step}. Aún necesita tus respuestas a # preguntas.}}',
  'auto.merged': 'Autopilot integró {change}. Para deshacerlo, copia: {command}',
  'auto.revert':
    '{change} está en main, pero no se conoce un comando seguro para deshacer este tipo de integración; revisa main antes de continuar.',
  'auto.notYet':
    'Este agente aún no está en Piloto automático; elige Claude Code, Codex u OpenCode para el Piloto automático.',
  'auto.failed': 'no se pudo confirmar la acción. Comprueba su resultado antes de continuar.',
  'auto.ai.floor':
    'esta versión espera a una persona: su informe no dibujó el mínimo en cada escena.',
  'auto.ai.selector':
    'esta versión espera a una persona: su informe no dice si el selector se ejecutó.',
  'auto.ai.checks': 'esta versión espera a una persona: una comprobación de su informe no pasó.',
  'auto.ai.critique':
    'esta versión espera a una persona: design/critique.md no revisa este commit.',
  'auto.ai.p0': 'esta versión espera a una persona: la crítica señala un P0.',
  'auto.ai.agreement':
    'esta versión espera a una persona: el segundo turno del selector añadió aspectos que no se dibujaron, o no respondió.',
  'auto.ai.agent':
    'esta versión espera a una persona: el aprobador solo funciona con Claude Code o Codex ({agent} está elegido para validar y no tiene un turno de solo lectura).',
  'auto.ai.codex-sandbox':
    'esta versión espera a una persona: el sandbox elevado de Windows de Codex no está configurado (configúralo una vez en Codex y vuelve a intentarlo).',
  'auto.ai.ci':
    'esta versión espera a una persona: en pruebas o en CI no se ejecuta ningún turno de aprobación.',
  'auto.ai.launch': 'esta versión espera a una persona: el turno de aprobación no pudo empezar.',
  'auto.ai.failed': 'esta versión espera a una persona: el turno de aprobación falló.',
  'auto.ai.timeout':
    'esta versión espera a una persona: el turno de aprobación tardó más de {seconds} segundos.',
  'auto.ai.shape':
    'esta versión espera a una persona: la respuesta del aprobador no tiene la forma pedida.',
  'auto.ai.builder':
    'esta versión espera a una persona: el aprobador no pudo demostrar que no es el agente que hizo el cambio.',
  'auto.ai.declined': 'esta versión espera a una persona: el aprobador la rechazó ({reason}).',
  'auto.ai.critic':
    'esta versión espera a una persona: el turno de crítica del estudio para este informe no terminó ({why}).',
  'auto.ai.secret':
    'esta versión espera a una persona: la respuesta del aprobador citaba un valor de {file}, así que se descartó.',
  'auto.ai.why.secret': 'su respuesta citaba un valor de {file} y se descartó',
  'auto.ai.why.ci': 'pruebas o CI',
  'auto.ai.why.launch': 'no pudo empezar',
  'auto.ai.why.failed': 'falló',
  'auto.ai.why.timeout': 'tardó demasiado',
  'auto.ai.why.shape': 'su respuesta no tenía la forma pedida',
};
