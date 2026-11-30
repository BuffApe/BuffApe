export const es = {
  'checks.environment.fileAccess':
    'Las comprobaciones tienen tu mismo acceso a los archivos. El archivo .env de este equipo de desarrollo solo debe contener valores de desarrollo y de pruebas, nunca secretos de producción.',
  'checks.environment.withoutSettings':
    'Las comprobaciones se ejecutaron sin la configuración del producto.',
  'checks.snapshot.running': 'Ya hay otra captura en curso.',
  'checks.snapshot.mergedBusy':
    'Se integró HEAD {commit}, pero su captura no se ejecutó: {reason} Ejecuta Captura de nuevo en main.',
  'checks.snapshot.aborted': 'La captura se detuvo antes de terminar.',
  'checks.snapshot.noRunner': 'No hay ningún ejecutor de capturas disponible.',
  'checks.snapshot.noReason': 'La captura no pasó y no proporcionó ningún diagnóstico.',
  'checks.snapshot.identity':
    'La captura no puede comenzar porque falló la consulta de identidad del proceso. Comprueba el acceso a la inspección de procesos y reinténtalo. Ruta del bloqueo: {path}',
  'checks.snapshot.owner':
    'No se puede identificar al propietario del bloqueo de captura en {path}. Comprueba el acceso a la inspección de procesos. Elimina ese bloqueo solo después de confirmar que no hay ninguna captura en curso.',
  'checks.snapshot.lock.access':
    'No se puede crear el bloqueo de captura en {path}. Comprueba el acceso a los archivos y vuelve a intentarlo.',
  'checks.snapshot.definition':
    'No se pudo leer la definición confirmada del producto o prototipo en main; la publicación queda cerrada.',
  'checks.snapshot.incomplete': 'La captura de HEAD {commit} no terminó.',
  'checks.snapshot.evidence.missing':
    'No hay evidencia de captura para HEAD {commit}. Ejecuta Captura en main. Evidencia: {path}',
  'checks.snapshot.evidence.empty':
    'La evidencia de captura está vacía en {path}; la publicación de HEAD {commit} queda cerrada. Ejecuta Captura en main.',
  'checks.snapshot.evidence.corrupt':
    'La evidencia de captura está dañada en {path}; la publicación de HEAD {commit} queda cerrada. Ejecuta Captura en main.',
  'checks.snapshot.evidence.unreadable':
    'No se puede leer ni escribir la evidencia de captura en {path}; la publicación de HEAD {commit} queda cerrada. Corrige el acceso y ejecuta Captura en main.',
  'checks.snapshot.evidence.open':
    'No se pudo escribir ni eliminar la evidencia de captura en {path}. La publicación sigue abierta por la captura anterior aprobada para HEAD {commit}. Corrige el acceso a los archivos y ejecuta Captura de nuevo.',
  'checks.snapshot.evidence.stale':
    'La evidencia de captura pertenece a {previous}, no a HEAD {commit} de main. Ejecuta Captura en main.',
  'checks.snapshot.evidence.locked':
    'Hay un bloqueo de captura en {path}. Ejecuta Captura para verificar su propietario antes de publicar HEAD {commit}.',
  'checks.snapshot.clean':
    'Main tiene trabajo sin confirmar. Confírmalo o guárdalo antes de ejecutar Captura.',
  'checks.snapshot.plan':
    'No se pudieron leer las comprobaciones de captura del cambio; la publicación queda detenida.',
  'checks.environment.root':
    'No se encontró el directorio del producto; las comprobaciones se han detenido.',
  'checks.snapshot.commit': 'Main cambió; vuelve a ejecutar la captura para el commit actual.',
  'checks.snapshot.moved':
    'Esta captura se ejecutó para {previous}; main cambió a HEAD {commit}. Ejecuta Captura de nuevo para el commit actual.',
  'checks.snapshot.afterMerge': 'La captura de pantallas se ejecuta después de integrar, en main.',
  'checks.snapshot.failed':
    'La captura de HEAD {commit} de main falló. {reason} Corrige o revierte el cambio y ejecuta Captura en main.',
};
