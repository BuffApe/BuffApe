import { createI18n } from '@buffcore/i18n';
import { en } from './messages.en.ts';

const es: typeof en = {
  'prototype.moduleFailed': 'El módulo no pudo cargar.',
  'prototype.moduleHttpError': 'La solicitud del módulo falló con HTTP {status}.',
  'prototype.loadFailure': '{scene}: {file}. Primer error: {error}',
  'prototype.importChain': 'Importaciones: {imports}',
  'prototype.smallTarget':
    '{element} "{label}": {width} x {height}. Dibuja el elemento pequeño dentro de un área táctil de {target} px, por ejemplo un icono de {icon} px dentro de un botón de {target} px.',
  'prototype.sceneHelp':
    'captura las escenas coincidentes; repite la opción o separa los patrones con comas',
  'prototype.sceneTimeoutHelp':
    'límite de renderizado por escena en segundos (30 por defecto; el reintento tiene el doble de tiempo)',
  'prototype.sceneTimeout': 'El renderizado no terminó en {seconds} segundos.',
  'prototype.timeoutRetried':
    'Se reintentaron una vez con el doble de tiempo de renderizado: {scenes}.',
  'prototype.renderRetried':
    'Se reintentó una vez tras un error de renderizado: {scene}. Primer error: {error}',
  'prototype.selectedPassed': 'Las escenas seleccionadas pasaron todas las comprobaciones.',
  'prototype.fullPassed':
    'Pasaron todas las comprobaciones. Guarda report.json, data.json y design.json en Git con tu cambio para la revisión. Las imágenes se quedan en este equipo.',
  'prototype.partialNoFailure':
    'Este informe es parcial porque no hay un informe completo anterior con escenas fallidas para este commit.',
  'prototype.partialCommit':
    'Este informe es parcial porque el informe anterior corresponde a otro commit.',
  'prototype.partialDirty':
    'Este informe es parcial porque el estado del trabajo sin guardar cambió desde la captura anterior.',
  'prototype.partialDesign':
    'Este informe es parcial porque el diseño cambió desde la captura anterior.',
  'prototype.partialInputs':
    'Este informe es parcial porque las entradas de la captura cambiaron o no se pudieron verificar.',
  'prototype.partialCoverage':
    'Este informe es parcial porque la selección no cubre todos los fallos o faltan otras escenas en la captura anterior.',
  'prototype.partialEvidence':
    'Este informe es parcial porque no se pudieron verificar las demás escenas o imágenes de la captura anterior.',
  'prototype.reportChanged':
    'El informe anterior cambió durante esta captura. Vuelve a capturar las escenas seleccionadas.',
  'prototype.invalidSceneTimeout':
    '--scene-timeout debe ser un número positivo de segundos, como máximo 2147483.647.',
  'prototype.unknownScene': 'Ninguna escena coincide con el patrón "{pattern}".',
  'prototype.checkoutChanged':
    'El árbol de trabajo cambió durante la captura (estaba en {before}, ahora está en {after}); vuelve a tomar la captura.',
  'prototype.renderFailed': 'El renderizado de la escena falló.',
  'prototype.devOverlay': 'Se estaba mostrando una superposición de error de desarrollo.',
  'prototype.fontMismatch':
    'Sugerencia para revisar: la escena "{scene}" muestra "{text}" con "{rendered}" en vez de "{expected}".',
  'prototype.mediaLate':
    'Sugerencia para revisar: la escena "{scene}" seguía cargando una fuente o una imagen después de {seconds} segundos; sus capturas la muestran como estaba.',
  'prototype.identicalMore': '{scenes}, y {count} más',
  'prototype.identical':
    'Estas escenas se ven exactamente iguales: {scenes}. Haz que se diferencien, o quita una.',
  'prototype.sceneStart': '  Capturando la escena "{scene}"…',
  'prototype.continuing':
    'Continuando desde la escena {next} de {total}: {count, plural, one {ya se completó # escena} other {ya se completaron # escenas}}.',
  'prototype.failedSnapshot':
    'Un informe de captura fallido o ilegible no puede registrar una versión. Corrige los fallos y toma otra captura.',
  'prototype.folderHeld':
    'Un programa sigue teniendo abierta la carpeta {folder}, por ejemplo el vigilante de archivos de un servidor de desarrollo; la captura siguió sin borrarla.',
  'prototype.folderExists':
    'No se pudo publicar la captura: la carpeta {folder} ya existe y no se pudo reemplazar. Toma la captura de nuevo.',
  'prototype.folderHeldPublish':
    'No se pudo publicar la captura: un programa sigue teniendo abierta la carpeta {folder}, por ejemplo el vigilante de archivos de un servidor de desarrollo. Detén ese programa o excluye prototype/snapshots de su vigilante y toma la captura de nuevo.',
  'prototype.unfinishedSnapshot':
    'La última captura de este commit no terminó: tómala de nuevo (todas las escenas) y luego registra.',
  'prototype.warming': '  Preparando {surface}…',
  'prototype.warmFailed':
    '  {surface} no se mostró al prepararse; cada escena reintenta una página que no cargó.',
  'prototype.relaunching': '  Reiniciando Chromium tras {count} escenas…',
  'prototype.retried': ' (un reintento)',
  'prototype.remade': 'regenerada',
  'prototype.problems': '{count} problema(s)',
  'prototype.sceneResult': '  {title}: {result}{retry}',
  'prototype.drawFallbacks':
    'Recargas completas en las escenas dibujadas en esta ejecución: {looks} apariencias, {scenes} escenas.',
  'prototype.sceneFailed': 'La escena "{scene}" falló{retry}: {detail}',
  'prototype.serverUnavailable':
    'El servidor "{server}" no responde para la escena "{scene}". {status}.',
  'prototype.serverExitCode': 'El último código de salida fue {code}',
  'prototype.serverSignal': 'La última salida fue por la señal {signal}',
  'prototype.serverStatusUnknown': 'Se desconoce el estado de salida',
  'prototype.serverUnknown': 'desconocido',
  'prototype.serverRetried': ' (reintentada cuando volvió el servidor)',
  'prototype.partialSnapshot':
    'Una captura parcial no puede registrar una versión. Captura todas las escenas primero.',
  'prototype.staleSnapshot':
    'La captura está desactualizada o ya no coincide con lo guardado. Captura todas las escenas de nuevo.',
  'prototype.staleInputs':
    'La captura está desactualizada: un archivo distinto de los registros de la versión cambió desde que se tomó: {files}{more, select, yes { (y {count, number} más)} other {}}. Vuelve a tomar la captura.',
  'prototype.dirtySnapshot':
    'Esta captura se tomó con trabajo sin guardar (o con un ape anterior que no lo indicaba). Guarda el trabajo y toma la captura de nuevo.',
  'prototype.lookMismatch':
    'El diseño o los datos de muestra de esta captura no son los que da el commit guardado. Guarda el trabajo y toma la captura de nuevo. Los datos de muestra deben dar los mismos valores cada vez que se leen: sin fechas del reloj ni valores al azar.',
  'prototype.lookUnread':
    'No se pudieron leer el diseño ni los datos de muestra del commit guardado: falló, tardó demasiado o es demasiado grande para copiarlo. Ejecuta ape prototype snapshot para ver por qué.',
  'prototype.unknownCommit': 'No existe el commit "{commit}" en este repositorio.',
  'prototype.noRecordedSnapshot':
    'El commit {commit} no tiene una captura con el informe y el modelo de datos registrados.',
  'prototype.snapshotMismatch':
    'La huella de los datos o del diseño de la captura registrada no coincide.',
  'prototype.person':
    'aprobar corresponde a una persona: ejecuta esto en tu propia terminal o aprueba en el banco de trabajo',
  'prototype.unknown': 'Cambio desconocido {change}: añádelo primero a plan/changes/.',
  'prototype.dirty':
    'Haz un commit primero: una versión del prototipo necesita una copia sin cambios. Guarda estos archivos o apártalos y vuelve a registrar: {files}.',
  'prototype.why': 'Indica en una línea qué cambió y por qué: --why "<line>".',
  'prototype.approved': '{change} ya se aprobó en v{version}.',
  'prototype.olderVersion':
    '{change} está aprobado en v{version}. Solo la versión guardada más reciente, v{latest}, puede reemplazarlo.',
  'prototype.personReplaces':
    '{change} está aprobado en v{version}. Solo una persona puede reemplazar esa aprobación.',
  'prototype.newerWaits':
    'Hay una versión más reciente (v{version}) registrada que espera aprobación.',
  'prototype.newerSigned':
    'Hay una versión más reciente (v{version}) registrada que espera aprobación: {signed} de {needed} firmaron.',
  'prototype.missing': '{change} no tiene la versión {version}.',
  'prototype.noApproval': '{change} no tiene una versión del prototipo aprobada.',
  'prototype.checkChange': '--check necesita --change <id> para leer su versión aprobada.',
  'prototype.confirm': 'Escribe {change} para aprobar v{version}: ',
  'prototype.cancelled': 'Aprobación cancelada: el identificador del cambio no coincide.',
  'prototype.identity': 'Configura git config user.email antes de aprobar.',
  'prototype.duplicateChange': '{change} está nombrado dos veces; no se registró nada.',
  'prototype.unreadableRecord':
    'No se puede leer prototype/versions/{change}.json; no se registró nada.',
  'prototype.changeRefused': '{change}: {reason}',
  'prototype.record': 'El registro de versiones no corresponde a {change}.',
  'prototype.milestoneInvalid': 'El hito {milestone} no está disponible: {reason}',
  'prototype.milestoneKey': 'usa una clave de hito como M-001 (tres dígitos).',
  'prototype.milestoneDuplicate':
    'una clave de hito o identificador de cambio se usa más de una vez.',
  'prototype.milestoneRoadmap': 'falta su encabezado único en plan/roadmap.md.',
  'prototype.milestoneChanges': 'un archivo de cambio no es válido.',
  'prototype.milestoneMembership':
    'los miembros del plan y los encabezados de cambio no coinciden.',
  'prototype.milestoneSource':
    'su commit de origen debe existir, tener un hash completo y ser antecesor de HEAD, con un plan que se pueda leer.',
  'prototype.milestoneMissing': 'falta su registro de versiones de hito.',
  'prototype.milestoneRecord': 'su registro de versiones de hito no es válido.',
  'prototype.milestoneCovers':
    'los cambios cubiertos no coinciden en orden con el commit de origen.',
  'prototype.milestoneApproval':
    'una aprobación no coincide con el origen y las huellas de su versión.',
  'prototype.milestoneNext': '{change} necesita la siguiente versión del hito ({milestone}).',
  'prototype.milestonePending': 'las versiones de hitos llegan con AP1.2',
  'prototype.scopeChanged':
    'El alcance de la aprobación cambió. Revisa la versión actual del hito e inténtalo de nuevo.',
  'prototype.fullSnapshot': 'Se necesita una captura completa y sin problemas de este origen.',
  'prototype.selectMilestone':
    'Selecciona el hito {milestone} para registrar o aprobar sus cambios cubiertos.',
  'prototype.noCovers':
    'Este hito no cubre ningún cambio; añade un cambio antes de registrar o aprobar.',
  'prototype.chooseMilestone':
    'Elige un solo hito para esta ejecución; no se registró ni aprobó ningún hito.',
  'prototype.signaturesNeeded': 'La versión del hito aún necesita las firmas requeridas.',
  'prototype.inputsUnavailable':
    'Las entradas de origen del prototipo no están disponibles; registra una captura completa compatible.',
  'prototype.inputsLarge':
    'El prototipo alcanza más archivos de los que la comprobación de la aprobación puede leer (el límite es {limit}), así que una edición posterior a una aprobación no puede juzgarse. Registra la versión de nuevo y apruébala de nuevo.',
  'prototype.moreFiles': '{count, number} más',
  'prototype.inputsResolver':
    'La aprobación no puede seguir las entradas de origen del prototipo, así que no están disponibles.{disk, select, none {} other { Estos archivos leen el disco al ejecutarse: {disk}.}}{outside, select, none {} other { Estos nombran una ruta fuera del repositorio: {outside}.}}{unread, select, none {} other { El análisis no puede leer estos archivos ni lo que nombran: {unread}.}}',
  'prototype.historyOnly':
    'La aprobación de este cambio era para su hito. Empieza un cambio nuevo para aprobarlo por sí solo.',
  'prototype.mergeRuleUnmet':
    'La versión del hito no tiene las firmas que pide la regla de integración.',
  'prototype.versionHelp':
    'Registra el origen de la captura completa como la siguiente versión del prototipo de cada cambio nombrado',
  'prototype.approveHelp': 'Aprueba una versión en tu propia terminal (solo una persona)',
  'prototype.versionsHelp': 'Lista las versiones del prototipo y marca la aprobada',
  'prototype.compareHelp': 'Compara datos, diseño y escenas entre versiones (o el commit actual)',
  'prototype.whyHelp': 'una línea sobre qué cambió y por qué',
  'prototype.numberHelp': 'el número de versión (por defecto, la última)',
  'prototype.jsonHelp': 'como JSON; salida 0 correcta, 1 rechazada, 2 no se pudo ejecutar',
  'prototype.changeHelp': 'compara con la versión del prototipo aprobada de este cambio',
  'prototype.checkHelp': 'salida 1 si hay diferencias sin justificar respecto al modelo aprobado',
  'prototype.recorded': 'Se registró {change} v{version}.',
  'prototype.savedApproval': 'Se aprobó {change} v{version}.',
  'prototype.row': '{change} v{version}{approved}: {commit} — {why}',
  'prototype.mark': ' (aprobada)',
  'prototype.design': 'Diseño cambiado: {changed} ({before} → {after})',
  'prototype.compareSame': 'No cambió nada entre v{from} y v{to}.',
  'prototype.compareSameCheckout': 'No cambió nada entre v{from} y el commit actual.',
  'prototype.scenes': 'Escenas añadidas: {added}; eliminadas: {removed}',
  'prototype.help':
    'El prototipo: capturas, versiones, aprobación, datos y exportación de un commit',
  'prototype.dataHelp':
    'Los registros y campos que implican los datos de ejemplo, comparados con una versión aprobada del prototipo',
  'prototype.snapshotFiles':
    'report.json y data.json: ejecuta ape prototype snapshot y haz un commit de los archivos',
  'prototype.mcpVersion':
    '`ape prototype version <change> --why <line> --json`: registra el commit de origen de la captura completa como la siguiente versión.',
  'prototype.mcpVersions':
    '`ape prototype versions [change] --json`: las versiones del repositorio y la única versión aprobada por cambio.',
  'prototype.mcpCompare':
    '`ape prototype compare <change> <a> [b] --json`: cambios de datos, hash de diseño y escenas entre versiones o respecto al commit actual.',
  'prototype.mcpData':
    '`ape prototype data [--change <id>] --json`: el modelo de datos de ejemplo comparado con la versión del prototipo aprobada de un cambio.',
  'prototype.changeInput': 'Un identificador de cambio, por ejemplo C-012',
  'prototype.dataInput': 'El cambio con cuyo modelo de datos aprobado se compara',
  'prototype.summary': '{count} tipos de registros en prototype/data/:',
  'prototype.recordRows': '{name} ({file}, {count} filas de ejemplo)',
  'prototype.required': 'obligatorio',
  'prototype.optional': 'opcional',
  'prototype.example': 'p. ej. {value}',
  'prototype.relationships': 'Relaciones:',
  'prototype.against': 'commit {commit} (su captura {snapshot})',
  'prototype.changes': 'Cambios respecto a {against}:',
  'prototype.noChanges': 'Sin cambios respecto a {against}.',
  'prototype.dataOwn': 'Los commits de este cambio modificaron estos archivos de ejemplo:',
  'prototype.dataMain': 'de main: {count, plural, one {# archivo} other {# archivos}} ({files})',
  'prototype.dataUnknown':
    'Se desconoce el estado de los datos del prototipo para {change}. {detail}',
  'prototype.dataHistory':
    'No se pudo verificar la rama del cambio y su historial compartido con main.',
  'prototype.dataAccess':
    'Se denegó el acceso al historial de Git o a los datos de ejemplo. Ejecuta `pnpm ape prototype data --check --change {change}` en tu terminal desde el árbol de trabajo del cambio.',
  'prototype.browserAccess':
    'Se denegó el permiso para iniciar Chromium de Playwright. Ejecuta `pnpm ape prototype snapshot` en tu terminal.',
  'prototype.portAccess':
    'Se denegó el permiso para abrir un puerto local para la captura. Ejecuta `pnpm ape prototype snapshot` en tu terminal.',
  'prototype.snapshotGitAccess':
    'Se denegó el acceso a los metadatos de Git del árbol de trabajo. Ejecuta `pnpm ape prototype snapshot` en tu terminal.',
  'prototype.snapshotLockAccess':
    'Se denegó el acceso al bloqueo de la captura en los metadatos de Git. Ejecuta `pnpm ape prototype snapshot` en tu terminal.',
  'prototype.snapshotDataAccess':
    'Se denegó el acceso de lectura a los datos de ejemplo en prototype/data. Ejecuta `pnpm ape prototype snapshot` en tu terminal.',
  'prototype.dataUncommitted': 'Los datos de ejemplo tienen ediciones sin guardar en un commit.',
  'prototype.linkedRemake':
    'Las capturas de pantalla no se rehacen a mano en un árbol de trabajo vinculado. Toma una captura completa: reutiliza las escenas que no cambiaron.',
  'prototype.noFreePort':
    'No hay un puerto libre para los servidores de la captura. Cierra algunos programas y toma la captura de nuevo.',
  'prototype.noInstall':
    'Este árbol de trabajo no tiene paquetes instalados. Instálalos desde el almacén de pnpm y toma la captura de nuevo.',
  'prototype.installChanged':
    'Se instalaron paquetes mientras se tomaba la captura, así que sus imágenes podrían no coincidir. Toma la captura de nuevo.',
  'prototype.portNotOurs':
    'Otro programa escucha donde corre el servidor {server}, así que no se puede confiar en las imágenes. Toma la captura de nuevo.',
  'prototype.portLookupFailed':
    'La captura no pudo comprobar quién escucha donde corre el servidor {server}, así que no se puede confiar en las imágenes. Toma la captura de nuevo.',
  'prototype.gitFailed':
    'Git no pudo decir si este es un árbol de trabajo vinculado, así que no se inició la captura. Comprueba que Git funciona aquí y toma la captura de nuevo.',
  'prototype.serverNotReady': 'El servidor {server} no respondió en {minutes} minutos.',
  'prototype.noSurfaceFolder':
    'Este producto no tiene una carpeta {server} con un package.json que iniciar.',
  'prototype.worktreeBusy':
    'Ya se está tomando otra captura de este cambio. Toma esta cuando termine.',
  'prototype.noSlot':
    'Ya se están tomando dos capturas en este repositorio. Toma esta cuando termine una.',
  'prototype.ownFirstHelp':
    'dibuja primero las escenas que cambió esta rama (el informe conserva su orden)',
  'prototype.belowFloor':
    'Esta captura tiene una escena dibujada en menos aspectos de los que necesita su matriz (la base: el tema del producto, claro y oscuro, sus idiomas y en-XA), o una escena de la base en un informe completo. Toma la captura de nuevo con ape prototype snapshot (con --full para un informe completo).',
  'prototype.selectorSkipped':
    'No se añadieron aspectos además de la base: {why}. Esta captura dibuja solo la base.',
  'prototype.selectorAdded':
    'El selector añadió {count, plural, one {# elección} other {# elecciones}} además de la base; report.json las lista en selector.',
  'prototype.selector.agent-unsupported':
    'el selector solo funciona con Claude Code o Codex (plan/agents.md indica {agent}, que no tiene un turno de solo lectura)',
  'prototype.selector.codex-sandbox':
    'el sandbox elevado de Windows de Codex no está configurado (configúralo una vez en Codex y vuelve a intentarlo)',
  'prototype.selector.ci': 'es una ejecución de CI o de pruebas',
  'prototype.selector.host':
    'el anfitrión inicia cada turno de agente, así que esta ejecución no puede',
  'prototype.selector.secret':
    'la respuesta del agente citaba un valor de {file}, así que se descartó',
  'prototype.selector.launch': 'no se pudo iniciar el agente',
  'prototype.selector.failed': 'el turno del agente falló',
  'prototype.selector.timeout': 'el turno del agente tardó más de {seconds} segundos',
  'prototype.selector.shape': 'el agente respondió con una forma no válida',
  'prototype.fullHelp':
    'dibuja todos los temas, modos y pseudoidiomas (la matriz completa), no solo la base',
  'prototype.pagesHelp':
    'páginas de escena abiertas a la vez, de 1 a 4 (por defecto, según los núcleos y la memoria libre, hasta 2 con escenas de administración)',
  'prototype.invalidPages': '--pages debe ser un número entero de 1 a {max}.',
  'prototype.lowMemory':
    'Este equipo tiene {free} MB de memoria libre y una captura necesita al menos {need} MB. Cierra algunos programas y toma la captura de nuevo, o define APE_SNAPSHOT_MIN_FREE_MB para cambiarlo.',
  'prototype.noRender':
    'No se dibujó ninguna escena: fallaron las comprobaciones del tema. Corrige el tema y toma la captura de nuevo para ver los hallazgos de cada escena.',
  'prototype.drift':
    'Este cambio tiene ediciones en los datos de ejemplo posteriores a su versión aprobada.',
  'prototype.baseHelp':
    'la ruta desde la que se sirve su raíz (/ por defecto), p. ej. /s/abc/, o ./ para rutas relativas a la página',
  'prototype.baseInvalid':
    '--base "{base}" no es una ruta simple. Usa ./ o una ruta como /s/abc/: letras, dígitos, - _ ~ y puntos, sin .. y sin dirección.',
  'prototype.exportServe':
    'Sirve esa carpeta en la raíz de cualquier servidor de archivos estáticos (p. ej. python -m http.server) y ábrela: sin API, base de datos ni servidor de desarrollo.',
  'prototype.exportServeBase':
    'Sirve esa carpeta en {base} de cualquier servidor de archivos estáticos y ábrela ahí: sin API, base de datos ni servidor de desarrollo.',
  'prototype.exportServeRelative':
    'Sirve esa carpeta bajo cualquier ruta de cualquier servidor de archivos estáticos y ábrela ahí: sin API, base de datos ni servidor de desarrollo.',
  'prototype.milestoneFull':
    'Un hito necesita cada escena dibujada en la matriz completa: toma un informe completo de este commit (ape prototype snapshot --full, que reutiliza lo que puede) y regístralo.',
};
/** The locale the prototype's words are shown in (also for the lists inside them). */
export const locale = () =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
const translator = createI18n({ catalogs: [{ en, es }] });
export const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  translator.t(locale(), key, values);
export const number = (value: number) => new Intl.NumberFormat(locale()).format(value);
