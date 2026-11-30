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
    'Necesita tu permiso fuera del estudio: {path}. Añade la carpeta a permissions.additionalDirectories en .claude/settings.local.json tú mismo. El estudio no concede permisos.',
  'chat.lines.end': 'Listo en {time}',
  'chat.lines.failed': 'Se detuvo tras {time}',
  'chat.lines.count': '{count, plural, one {# llamada denegada} other {# llamadas denegadas}}',
};
