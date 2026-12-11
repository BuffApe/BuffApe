export const es = {
  'ui.save.task':
    '{step, select, brief {Guardar resumen} plan {Guardar plan} journeys {Guardar recorridos} structure {Guardar estructura} brand {Guardar marca} prototype {Guardar prototipo} build {Guardar desarrollo} release {Guardar publicación} level {Guardar nivel} prototype_approval {Aprobar prototipo} places_approval {Aprobar lugares} other {Guardar paso}}',
  'ui.save.unsaved':
    '{count, plural, one {# archivo sigue} other {# archivos siguen}} sin guardar en este cambio.',
  'ui.save.unreadable': 'El estudio no pudo confirmar qué archivos se guardaron en este cambio.',
  'ui.save.commitUnknown':
    'Git o una comprobaci\u00f3n del repositorio se ejecut\u00f3, pero no se pudo confirmar el commit de este guardado en HEAD (un hook pudo hacer un commit encima o mover HEAD), as\u00ed que revisa el commit y el \u00edndice antes de continuar. En la carpeta del producto ejecuta git reset HEAD -- con estas rutas: {files} (solo cambia lo que Git tiene preparado, nunca tus archivos), y no hagas commit desde una terminal antes de ese paso, porque podr\u00eda deshacer el guardado. Despu\u00e9s recarga la lista de archivos y guarda de nuevo si todav\u00eda las muestra. Para una aprobaci\u00f3n de prototipo, ejecuta en su lugar git checkout HEAD -- con la ruta de ese registro (prototype/versions/<change>.json): si el registro muestra entonces la aprobaci\u00f3n, est\u00e1 guardada; si no, vuelve a aprobar.',

  'ui.save.secret': 'No se pueden guardar rutas secretas: {file}.',
  'ui.save.protected':
    'El estudio no guarda rutas protegidas: {files}. Desmárcalas; si el cambio debe quedarse, revísalo y haz el commit tú mismo.',
  'ui.save.protection':
    'No se guardó nada: el estudio no puede leer agents.protected en el buffcore.config.ts confirmado. Escríbelo como una lista simple de rutas entre comillas, haz tú el commit y guarda de nuevo.',
  'ui.save.link': 'No se puede guardar un enlace ni una ruta fuera del repositorio: {file}.',
  'ui.save.exact':
    'Los archivos preparados difieren del conjunto revisado. Revisa de nuevo el origen.',
  'ui.save.checksChanged':
    'No se creó ningún commit, porque una comprobación del repositorio cambió estos archivos después de la revisión: {files}. Revísalos y guarda de nuevo.',
  'ui.save.workingChanged':
    'Las comprobaciones del repositorio dejaron archivos de trabajo modificados fuera del commit. Revisa y guarda esos cambios antes de continuar.',
  'ui.save.afterUnknown':
    'Existe un commit, pero no se pudo confirmar qué contiene frente a los archivos que revisaste, así que no se muestra como guardado. Revisa el commit y el estado de Git antes de continuar.',

  'ui.save.linked': 'No se guardó nada.',
  'ui.save.snapshotAgain':
    'No se guardó nada: los archivos de la instantánea en esta copia de trabajo ya no son los que tomó su última instantánea. Toma la instantánea de nuevo.',
  'ui.save.invalid':
    'Elige Idea, Plan, Marca, Recorridos, Estructura, Prototipo, Construir o Publicar para guardar.',
  'ui.save.running': 'Espera a que termine la conversación del ciclo antes de guardar este paso.',
  'ui.save.main': 'Abre main antes de guardar este paso.',
  'ui.save.empty': 'No hay nada que guardar para este paso.',
  'ui.save.markBuiltUnavailable':
    'Este cambio no se puede marcar como construido. Actualiza Trabajo y revisa el prototipo aprobado.',
  'ui.save.markBuiltShallow':
    'Carga el historial completo de Git antes de marcar este cambio como construido.',
  'ui.save.markBuiltDone': 'Marcado como construido.',
  'ui.save.preview':
    'Elige los archivos para este guardado, revisa el conjunto y confirma su huella.',
  'ui.save.done': 'Guardado: {files}.',
  'ui.save.staged':
    'Siguen preparados (un commit desde una terminal aplicaría estos cambios, incluida cualquier eliminación): {files}{count, plural, =0 {} other { y # más}}.',
  'ui.save.index':
    'El commit {commit} existe, pero no se pudo actualizar el índice. Cierra cualquier otra operación de Git; elimina .git/index.lock solo si quedó abandonado y, en la carpeta del producto, ejecuta git reset HEAD -- con estas rutas: {files}.',
  'ui.save.indexUnread':
    'Git no pudo listar qué rutas preparadas difieren de ese commit, así que puede haber quedado alguna más: en la carpeta del producto ejecuta git status y git reset HEAD -- con cualquier ruta que aparezca preparada pero ya esté en el commit.',
  'ui.save.timeout':
    'Git o un hook del producto tardó demasiado y se detuvo. Revisa git status antes de volver a guardar.',
  'ui.save.held': 'Git o un hook del producto rechazó el guardado. No se creó ningún commit.',
  'ui.save.hooksEdited':
    'El guardado se detuvo antes de ejecutar ningún hook: estos archivos de la carpeta de hooks difieren del último commit: {files}. Confírmalos o descártalos y vuelve a guardar. No se creó ningún commit.',
  'ui.save.hooksMore': '{count, number} más',
  'ui.save.gitBusy':
    'Git está ocupado: el turno de un agente cambió los ajustes de git, y la revisión tras el turno los restaurará. No se guardó nada; guarda de nuevo cuando termine el turno.',
  'ui.save.busy': 'Hay otro guardado en curso. Espera a que termine.',
  'ui.save.gitVersion': 'Guardar desde el estudio requiere Git 2.36 o posterior.',
  'ui.save.mainMoved':
    'Main cambió o estaba bloqueada mientras se guardaba, así que no se creó ningún commit. Recarga la lista de archivos y guarda de nuevo. Si se repite sin que se ejecute otro comando de Git, elimina el archivo de bloqueo abandonado que indica git rev-parse --git-path refs/heads/main.lock en la carpeta del producto.',
};
