export const es = {
  'chat.lines.codexPreparing':
    'Esperando a Codex. Es posible que el entorno aislado de Windows aún se esté preparando.',
  'chat.lines.codexIdle':
    'Codex seguía esperando para iniciar después de {time}. El estudio le pidió que se detuviera.',
  'chat.lines.read': 'Leyó {target}',
  'chat.lines.edit': 'Editó {target}',
  'chat.lines.write': 'Escribió {target}',
  'chat.lines.search': 'Buscó {target}',
  'chat.lines.ran': 'Ejecutó {target}',
  'chat.lines.fetch': 'Consultó {target}',
  'chat.lines.other': 'Herramienta: {target}',
  'chat.lines.refused': 'No se permite en este paso',
  'chat.lines.refusal.redirect':
    'La salida redirigida de {target} requiere otro permiso, así que ejecuta la comprobación sola en primer plano.',
  'chat.lines.refusal.monitor':
    'Monitor puede ejecutar sus propios comandos, así que ejecuta la comprobación directamente en primer plano.',
  'chat.lines.refusal.taskOutput':
    'Claude necesita permiso para leer la salida de la tarea ({target}), así que ejecuta la comprobación en primer plano.',
  'chat.lines.refusal.command':
    'Claude necesita permiso para ejecutar {target} en este paso, así que usa un comando de la lista o pide a la persona que lo ejecute.',
  'chat.lines.refusal.permission':
    'Claude necesita permiso para {verb, select, read {leer {target}} edit {editar {target}} write {escribir en {target}} search {buscar {target}} other {usar {target}}} en este paso, así que pregunta a la persona cómo continuar.',
  'chat.lines.permission':
    'Necesita tu permiso para leer una carpeta fuera del producto: {path}. Permítela en el estudio o continúa sin ella.',
  'chat.lines.allowed': '{by} permitió al agente leer {path}.',
  'chat.lines.askOnce': 'Permitido una vez: {command}',
  'chat.lines.askAlways': 'Siempre permitido en este paso: {command}',
  'chat.lines.askRefused': 'No permitido: {command}',
  'chat.lines.askEnded': 'Nadie respondió, así que esto no se ejecutó: {command}',
  'chat.ask.switchMode': 'Cambiar al modo: {mode}',
  'chat.ask.none': 'El agente ya no espera esta respuesta.',
  'chat.ask.onceOnly': 'Esto solo se puede permitir una vez.',
  'chat.allow.none': 'Este mensaje no pide ninguna carpeta.',
  'chat.allow.notAbsolute': 'El estudio solo permite una carpeta indicada con su ruta completa.',
  'chat.allow.missing': 'Esa carpeta ya no está.',
  'chat.allow.notFolder': 'Esa ruta es un archivo, no una carpeta.',
  'chat.allow.root': 'El estudio nunca permite una unidad o un disco entero.',
  'chat.allow.home': 'El estudio nunca permite tu carpeta personal ni una carpeta que la contenga.',
  'chat.allow.secrets':
    'El estudio nunca permite una carpeta de accesos o claves, como .ssh, .aws o secrets.',
  'chat.allow.inside':
    'Esa carpeta está dentro de este producto, así que el agente ya puede leerla.',
  'chat.allow.linked':
    'Esa carpeta es un enlace a otro sitio, así que el estudio no la permite. Añade la carpeta real a .claude/settings.local.json tú mismo.',
  'chat.allow.settings':
    'El archivo .claude/settings.local.json del producto no contiene ajustes que el estudio pueda leer, así que se dejó como estaba.',
  'chat.lines.end': 'Listo en {time}',
  'chat.lines.failed': 'Se detuvo tras {time}',
  'chat.lines.count': '{count, plural, one {# llamada denegada} other {# llamadas denegadas}}',
  'chat.lines.undone': 'Deshecho tras este turno: {paths}{more, plural, =0 {} other { y # más}}',
  'chat.lines.changedOutside':
    'Cambiado fuera de este trabajo durante el turno: {paths}{more, plural, =0 {} other { y # más}}',
  'chat.lines.checkRefused':
    'Queda para una persona, porque la comprobación no podía escribir con seguridad más allá: {paths}{more, plural, =0 {} other { y # más}}',
  'chat.lines.checkUnfinished':
    'La comprobación no pudo terminar, así que este turno falló: {paths}{more, plural, =0 {} other { y # más}}',
};
