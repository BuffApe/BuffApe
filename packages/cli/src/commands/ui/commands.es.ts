export const es = {
  'ui.snapshot.progress.done': 'Captura: {done} escenas completadas.',
  'ui.snapshot.progress.total': 'Captura: {done}/{total} escenas completadas.',
  'ui.snapshot.failed.evidence':
    'No se pudo guardar la prueba de captura; la publicaci\u00f3n est\u00e1 cerrada. Ejecuta Captura de nuevo.',
  'ui.snapshot.failed.evidence.open':
    'No se pudo eliminar la prueba de captura anterior; la publicaci\u00f3n sigue abierta. Revisa la prueba guardada antes de continuar.',
  'ui.checks.command': 'Comprobaci\u00f3n',
  'ui.checks.failed':
    'Fallaron las comprobaciones; corrige los problemas indicados y vuelve a ejecutarlas.',
  'ui.snapshot.more': 'y {count, number} m\u00e1s',
  'ui.snapshot.lock.failed': 'La acción no pudo terminar; revisa su bloqueo y vuelve a intentarlo.',
  'ui.snapshot.finding.hidden': 'Este hallazgo tiene detalles que no se muestran aquí.',
  'ui.snapshot.failed.problems':
    'La captura falló; corrige los problemas indicados y vuelve a tomarla.',
  'ui.snapshot.failed.empty':
    'La captura falló antes de poder enumerar problemas; vuelve a tomarla.',
  'ui.snapshot.failed.timeout': 'La captura alcanzó su límite de tiempo; vuelve a tomarla.',
  'ui.snapshot.failed.keptScene': 'La escena "{scene}" tiene un problema en {path}.',
  'ui.snapshot.failed.output': 'La captura alcanzó su límite de salida; vuelve a tomarla.',
  'ui.snapshot.failed.servers': 'Inicia los servidores de desarrollo y vuelve a tomar la captura.',
  'ui.compare.failed': 'La comparación alcanzó su límite de tiempo. Vuelve a intentarlo.',
  'ui.compare.output':
    'La salida de la comparación se cortó al alcanzar su límite. Ejecuta el mismo comando pnpm ape prototype compare en una terminal.',
  'ui.compare.notVersion':
    'Una versión es un número como 4 o v4; lista las versiones registradas con pnpm ape prototype versions.',
  'ui.compare.unknownChange':
    'Ese no es un identificador de cambio; usa uno de plan/changes, como C-012.',
  'ui.compare.noVersion':
    'Este cambio no tiene esa versión registrada; lista sus versiones con pnpm ape prototype versions.',
  'ui.compare.noFromSnapshot':
    'La captura de {version, select, unknown {la primera versión que nombraste} other {v{version}}} falta, está sin terminar, cambió o no se puede leer. Compara otras versiones registradas o toma una captura nueva y registra una versión nueva.',
  'ui.compare.noToSnapshot':
    'La captura de {version, select, unknown {la segunda versión que nombraste} other {v{version}}} falta, está sin terminar, cambió o no se puede leer. Compara otras versiones registradas o toma una captura nueva y registra una versión nueva.',
  'ui.compare.noCheckoutSnapshot':
    'La comparación no pudo seleccionar una captura utilizable del commit actual. Si hay un informe malformado en prototype/snapshots/, repáralo o elimínalo y guarda el cambio en un commit antes de volver a comparar. Si falta una captura terminada, ejecuta pnpm ape prototype snapshot para todas las escenas y guarda la captura en un commit.',
  'ui.compare.noGit':
    'Git no pudo leer el historial del repositorio. Revisa la copia de trabajo y comprueba que los commits de la comparación estén disponibles.',
  'ui.compare.unexpected':
    'La comparación falló de forma inesperada. Ejecuta pnpm ape prototype versions --json. Si ese comando falla, revisa el archivo del cambio en prototype/versions/. Si las versiones son correctas, informa del fallo de la comparación.',
  'ui.snapshot.noChange': 'No hay ningún cambio seleccionado para una instantánea.',
  'ui.shot.invalid': 'El estudio pidió una imagen que no se puede tomar.',
  'ui.shot.notRunning':
    'La app no está en marcha, así que no se puede capturar la pantalla marcada.',
  'ui.shot.failed': 'No se pudo capturar la pantalla marcada: {reason}',
  'ui.snapshot.readFailed': 'Git no pudo leer el código guardado.',
  'ui.snapshot.proof':
    'Registrar versión necesita una prueba de captura válida y sin cambios para este cambio, código guardado y copia de trabajo. Guarda los archivos de revisión y toma una nueva captura si es necesario.',
  'ui.snapshot.linked':
    '{coding, select, yes {{here, select, yes {Este estudio está abierto en la copia de trabajo donde se está construyendo {change}} other {{change} se está construyendo en su propia copia de trabajo}}. Su prototipo aprobado está en main, así que no hay nada que registrar desde esa copia de trabajo. Tomar instantánea la dibuja allí con sus propios servidores, y Guardar conserva los archivos de su instantánea en la rama del cambio.} other {{here, select, yes {Este estudio está abierto en la copia de trabajo propia de {change}} other {{change} está en la copia de trabajo {path}}}. Tomar instantánea la dibuja allí con sus propios servidores, y Guardar conserva los archivos de su instantánea en la rama del cambio. El estudio registra solo en main, así que en una terminal en {here, select, yes {esta carpeta} other {esa carpeta}}: haz commit de todos sus cambios y de la nueva carpeta prototype/snapshots, y luego ejecuta pnpm ape prototype version {change} --why "qué cambió".}}',
  'ui.snapshot.timeout':
    'La captura superó el límite de {minutes, number} minutos y se detuvo. No se registró ninguna prueba válida.',
  'ui.snapshot.exit': 'El proceso de la captura terminó con el código {code, number}.',
  'ui.snapshot.log.exit':
    'La captura se detuvo con el código de salida {code, number} antes de poder enumerar problemas. Toda su salida está en este archivo.',
  'ui.snapshot.log.timeout':
    'La captura se detuvo en su límite de {minutes, number} minutos. Lo que imprimió está en este archivo.',
  'ui.snapshot.log.signal':
    'La captura fue detenida por la señal {signal} antes de poder enumerar problemas. Toda su salida está en este archivo.',
  'ui.snapshot.log.timeoutAny':
    'La captura se detuvo en su límite de tiempo. Lo que imprimió está en este archivo.',
  'ui.snapshot.log.output':
    'La captura se detuvo en su límite de salida. Lo que imprimió está en este archivo.',
  'ui.snapshot.log.noReport':
    'La captura terminó sin escribir su resultado. Toda su salida está en este archivo.',
  'ui.snapshot.signal': 'El proceso de la captura se detuvo con la señal {signal}.',
  'ui.snapshot.stopped':
    'La captura se detuvo por solicitud. No se registró ninguna prueba válida.',
  'ui.snapshot.shutdown':
    'La captura se detuvo porque se cerró el estudio. No se registró ninguna prueba válida.',
  'ui.snapshot.sourceChanged':
    'El código guardado cambió durante la captura. Toma una nueva captura.',
  'ui.snapshot.failure': 'La captura {change} falló: {reason}',
  'ui.snapshot.output':
    'La captura superó el límite de salida y se detuvo. No se registró ninguna prueba válida.',
  'ui.prototype.reason': 'Registrado desde el estudio tras guardar el código.',
  'ui.run.unknown': 'No hay nada que ejecutar para {id}.',
  'ui.run.running': '{id} ya se está ejecutando.',
};
