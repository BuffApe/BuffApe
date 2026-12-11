import { createI18n } from '@buffcore/i18n';

export const en = {
  'change.merge.approval':
    "The merge approval rule does not hold for this change. It reads your host's approval, or else the committed prototype record: main's for a change built in a studio worktree (approve on main and commit it there), the branch's for your own checkout.",
  'change.merge.records':
    "This change edits prototype approval records it may not (another change's, or its own approvals when it was built in a studio worktree), or changes a path with ~ followed by a digit in a name, which on Windows can stand for another name (PROTOT~1 for prototype). Undo those edits on the branch and approve through main or your host, then merge.",
  'change.merge.help': 'Merge one change into main after its checks pass',
  'change.merge.json': 'Print the result as JSON',
  'change.merge.done': 'Merged {change}: {commit}',
  'change.merge.snapshot':
    'The screen snapshot still has to pass on main. Open the studio and run Snapshot.',
  'change.merge.dirty': 'The checkout has uncommitted work. Commit or set it aside first.',
  'change.merge.busy': 'Another merge is running, or main moved. Try again when it finishes.',
  'change.merge.releasing': 'A release is deploying. Merges wait until it ends; try again then.',
  'change.merge.locked':
    'A merge lock is held at {path}. If no merge is running (one was stopped part-way), delete that file and try again.',
  'change.merge.conflict': 'This branch conflicts with main. Resolve it in the change worktree.',
  'change.merge.migration': 'main already has {id}: renumber yours',
  'change.merge.migrationHistory':
    'Deepen the Git history to check whether the migration numbers clash with main.',
  'change.merge.before': 'The change checks failed in its worktree.',
  'change.merge.after': 'The change checks failed on the merged commit. Main has not moved.',
  'change.merge.held': 'Git held the merge. Check main before retrying.',
  'change.merge.gitBusy':
    'Git is busy: an agent’s turn changed git’s settings, and the check after it will restore them. Nothing was merged; merge again when the turn ends.',
  'change.merge.stopped': 'The automatic merge stopped before publishing.',
  'change.merge.protected':
    "Held for a person: this change touches protected paths or lowers coverage floors, by the list in main's committed buffcore.config.ts: {files}. Review it and merge it with Git yourself.",
  'change.merge.protection':
    "Main has no committed buffcore.config.ts, or ape cannot read its agents list without running it, so ape holds every merge. Commit the file on main as export default '{ … }' or export default defineProduct('{ … }'), with agents.protected as a plain list of quoted paths (no variables, spreads, satisfies or a separate export), then merge again.",
  'change.merge.more': '{count, number} more',
  'change.merge.moved':
    "Main moved while this merge was checked (ape did not move it). Check main's latest commits before merging again.",
  'change.merge.sourceMoved': 'The change branch moved during the merge checks. Try again.',
  'change.merge.candidateMoved':
    'The temporary merge checkout no longer points to the checked commit. Try again.',
  'change.merge.candidateUnreadable':
    'Could not read the temporary merge checkout’s HEAD. Try again.',
  'change.merge.already': 'The change is already on main.',
  'change.merge.missing': 'Name one change with a registered worktree, such as C-012.',
  'change.merge.unmerged': 'This branch is not merged into main. Keep its worktree.',
  'change.merge.remove': 'Git could not remove this worktree. Keep it and inspect its status.',
  'change.merge.invalid': 'The request must name a change and a supported action.',
  'change.merge.why.check': 'The failing check: {name} (exit code {code}).',
  'change.merge.why.tasks': 'Failing tasks: {tasks}.',
  'change.merge.why.log': 'The full output is in {path} in the main checkout.',
  'change.merge.why.noLog': 'No log was written: the output could not be made safe to keep.',
  'change.merge.logCut':
    '[Earlier output is not kept: this log holds the last 256,000 characters.]',
  'change.merge.logLongLine': '[A line too long to keep.]',
  'change.merge.why.start': 'The checks could not run to the end.',
  'change.merge.why.changed':
    'The checks changed files in the merged checkout, which must stay exactly as committed.',
  'change.merge.why.missing':
    "The merged commit needs a package that the main checkout doesn't have. A person can merge it at a terminal with git, then run pnpm install.",
  'change.merge.why.slow': 'The checks timed out after {seconds, number} s.',
  'change.merge.why.killed':
    'The failing check: {name} was stopped{signal} after {minutes, plural, =0 {less than a minute} one {# minute} other {# minutes}}.',
  'change.merge.why.killedAll':
    'The checks were stopped{signal} after {minutes, plural, =0 {less than a minute} one {# minute} other {# minutes}}.',
  'change.merge.install': 'The checks did not run on the merged commit. Main has not moved.',
  'change.merge.why.install':
    "Its packages could not be installed from this computer's store (pnpm offline, with the lockfile frozen and no scripts). A person can merge it at a terminal with git, then run pnpm install.",
  'change.merge.why.installSlow':
    'Installing its packages took longer than {seconds, number} s, so it was stopped.',
  'change.merge.why.link':
    "Its packages name a folder outside its checkout (a link:, file: or portal: path, or a workspace folder) that main's lockfile does not link, so nothing was installed. Review its lockfile and package.json files before a person merges it with git.",
  'change.merge.why.setting':
    'It changes pnpm settings a merge does not install with (in .npmrc, pnpm-workspace.yaml, or the pnpm, packageManager or devEngines field of package.json), so nothing was installed. Review them before a person merges it with git.',
  'change.merge.why.patch':
    'It changes a patch its packages are patched with, or a patch is missing or names a file outside its package, so nothing was installed. Only patches exactly as main has them are installed; review them before a person merges it with git.',
  'change.merge.why.manifest':
    'Its lockfile has no package.json beside it as a plain file, so pnpm would work in a folder above the checkout; nothing was installed. Review it before a person merges it with git.',
  'change.merge.why.package':
    "One of its packages is not one a merge installs by itself, so nothing was installed. A merge installs only a registry package exactly as main's lockfile has it, or a workspace, link: or file: folder inside its checkout whose plain package.json names plain commands: a new registry package, a tarball, a git or URL package, a folder with package.yaml or package.json5, or a bin folder (directories.bin) is not installed automatically. A person can merge it at a terminal with git, then run pnpm install.",
  'change.merge.leftover':
    'This merge did not move main, but ape could not remove its temporary checkout (an ape-merge folder inside .git). Before you delete that folder, remove each link or junction in it on its own (never what it points to), then run git worktree prune.',
  'change.merge.tail': 'What failed:',
  'change.merge.tailNone': 'No output is shown.',
  'change.merge.tailLong': 'The last line of the output is too long to show.',
  'change.merge.tailWithheld': 'The output could not be made safe to show, so none is shown.',
};

const messages = createI18n({
  catalogs: [
    {
      en,
      es: {
        'change.merge.approval':
          'La regla de aprobación para integrar no se cumple para este cambio. Lee la aprobación de tu anfitrión o, si no, el registro confirmado del prototipo: el de main para un cambio hecho en un árbol del estudio (aprueba en main y confírmalo allí), el de la rama para tu propio árbol.',
        'change.merge.records':
          'Este cambio edita registros de aprobación del prototipo que no le corresponden (los de otro cambio o, si se hizo en un árbol del estudio, sus propias aprobaciones), o cambia una ruta con ~ seguido de un dígito en un nombre, que en Windows puede designar otro nombre (PROTOT~1 por prototype). Deshaz esas ediciones en la rama, aprueba en main o con tu anfitrión y vuelve a integrar.',
        'change.merge.help': 'Integrar un cambio en main después de pasar sus comprobaciones',
        'change.merge.json': 'Mostrar el resultado en JSON',
        'change.merge.done': 'Integrado {change}: {commit}',
        'change.merge.snapshot':
          'La captura de pantallas aún tiene que pasar en main. Abre el estudio y ejecuta Captura.',
        'change.merge.dirty': 'Hay trabajo sin confirmar. Confírmalo o guárdalo aparte primero.',
        'change.merge.busy': 'Hay otra integración en curso o main cambió. Inténtalo al terminar.',
        'change.merge.releasing':
          'Se está desplegando una versión. Las integraciones esperan a que termine; vuelve a intentarlo entonces.',
        'change.merge.locked':
          'Hay un bloqueo de integración en {path}. Si no hay ninguna en curso (una se detuvo a medias), borra ese archivo y vuelve a intentarlo.',
        'change.merge.conflict':
          'La rama tiene conflictos con main. Resuélvelos en el árbol del cambio.',
        'change.merge.migration': 'main ya tiene {id}: cambia el número de tu migración',
        'change.merge.migrationHistory':
          'Amplía el historial de Git para comprobar si los números de migración coinciden con los de main.',
        'change.merge.before': 'Las comprobaciones del cambio fallaron en su árbol de trabajo.',
        'change.merge.after': 'Las comprobaciones fallaron en la integración. Main no ha cambiado.',
        'change.merge.held': 'Git detuvo la integración. Revisa main antes de reintentar.',
        'change.merge.gitBusy':
          'Git está ocupado: el turno de un agente cambió los ajustes de git, y la revisión tras el turno los restaurará. No se integró nada; vuelve a integrar cuando termine el turno.',
        'change.merge.stopped': 'La integración automática se detuvo antes de publicarse.',
        'change.merge.protected':
          'En espera de una persona: este cambio afecta rutas protegidas o baja umbrales de cobertura, según la lista del buffcore.config.ts confirmado en main: {files}. Revísalo e intégralo tú con Git.',
        'change.merge.protection':
          "Main no tiene un buffcore.config.ts confirmado, o ape no puede leer su lista de agentes sin ejecutarlo, así que ape detiene toda integración. Confirma en main el archivo como export default '{ … }' o export default defineProduct('{ … }'), con agents.protected como una lista simple de rutas entre comillas (sin variables, spreads, satisfies ni un export aparte), y vuelve a integrar.",
        'change.merge.more': '{count, number} más',
        'change.merge.moved':
          'Main cambió mientras se comprobaba esta integración (ape no lo movió). Revisa los últimos commits de main antes de volver a integrar.',
        'change.merge.sourceMoved':
          'La rama del cambio avanzó durante las comprobaciones de integración. Vuelve a intentarlo.',
        'change.merge.candidateMoved':
          'El árbol de trabajo temporal de integración ya no apunta al commit comprobado. Vuelve a intentarlo.',
        'change.merge.candidateUnreadable':
          'No se pudo leer el HEAD del árbol de trabajo temporal de integración. Vuelve a intentarlo.',
        'change.merge.already': 'El cambio ya está en main.',
        'change.merge.missing': 'Indica un cambio con un árbol registrado, como C-012.',
        'change.merge.unmerged':
          'Esta rama no está integrada en main. Conserva su árbol de trabajo.',
        'change.merge.remove': 'Git no pudo eliminar este árbol. Consérvalo y revisa su estado.',
        'change.merge.invalid': 'La solicitud debe indicar un cambio y una acción admitida.',
        'change.merge.why.check': 'La comprobación que falló: {name} (código de salida {code}).',
        'change.merge.why.tasks': 'Tareas que fallaron: {tasks}.',
        'change.merge.why.log': 'La salida completa está en {path} en la copia principal.',
        'change.merge.why.noLog':
          'No se escribió ningún registro: no se pudo hacer segura la salida para guardarla.',
        'change.merge.logCut':
          '[La salida anterior no se conserva: este registro guarda los últimos 256.000 caracteres.]',
        'change.merge.logLongLine': '[Una línea demasiado larga para conservarla.]',
        'change.merge.why.start': 'Las comprobaciones no pudieron ejecutarse hasta el final.',
        'change.merge.why.changed':
          'Las comprobaciones cambiaron archivos en la copia integrada, que debe quedar exactamente como está confirmada.',
        'change.merge.why.missing':
          'La integración necesita un paquete que la copia principal no tiene. Una persona puede integrarla en una terminal con git y luego ejecutar pnpm install.',
        'change.merge.why.slow': 'Las comprobaciones superaron el límite de {seconds, number} s.',
        'change.merge.why.killed':
          'La comprobación que falló: {name} se detuvo{signal} tras {minutes, plural, =0 {menos de un minuto} one {# minuto} other {# minutos}}.',
        'change.merge.why.killedAll':
          'Las comprobaciones se detuvieron{signal} tras {minutes, plural, =0 {menos de un minuto} one {# minuto} other {# minutos}}.',
        'change.merge.install':
          'Las comprobaciones no se ejecutaron en la integración. Main no ha cambiado.',
        'change.merge.why.install':
          'Sus paquetes no se pudieron instalar desde el almacén de este equipo (pnpm sin conexión, con el lockfile congelado y sin scripts). Una persona puede integrarla en una terminal con git y luego ejecutar pnpm install.',
        'change.merge.why.installSlow':
          'La instalación de sus paquetes superó {seconds, number} s y se detuvo.',
        'change.merge.why.link':
          'Sus paquetes nombran una carpeta fuera de su copia (una ruta link:, file: o portal:, o una carpeta del workspace) que el lockfile de main no enlaza, así que no se instaló nada. Revisa su lockfile y sus package.json antes de que una persona la integre con git.',
        'change.merge.why.setting':
          'Cambia ajustes de pnpm con los que una integración no instala (en .npmrc, pnpm-workspace.yaml, o el campo pnpm, packageManager o devEngines de package.json), así que no se instaló nada. Revísalos antes de que una persona la integre con git.',
        'change.merge.why.patch':
          'Cambia un parche con el que se parchean sus paquetes, o falta un parche o nombra un archivo fuera de su paquete, así que no se instaló nada. Solo se instalan los parches tal como los tiene main; revísalos antes de que una persona la integre con git.',
        'change.merge.why.manifest':
          'Su lockfile no tiene al lado un package.json como archivo normal, así que pnpm trabajaría en una carpeta por encima de la copia; no se instaló nada. Revísalo antes de que una persona la integre con git.',
        'change.merge.why.package':
          'Uno de sus paquetes no es de los que una integración instala por sí sola, así que no se instaló nada. Una integración solo instala un paquete del registro tal como lo tiene el lockfile de main, o una carpeta del workspace, link: o file: dentro de su copia cuyo package.json, como archivo normal, nombre comandos simples: un paquete nuevo del registro, un tarball, un paquete de git o de una URL, una carpeta con package.yaml o package.json5, o una carpeta de comandos (directories.bin) no se instala automáticamente. Una persona puede integrarla en una terminal con git y luego ejecutar pnpm install.',
        'change.merge.leftover':
          'Esta integración no movió main, pero ape no pudo eliminar su copia temporal (una carpeta ape-merge dentro de .git). Antes de borrar esa carpeta, elimina cada enlace o unión que contenga por sí solo (nunca aquello a lo que apunta) y luego ejecuta git worktree prune.',
        'change.merge.tail': 'Qué falló:',
        'change.merge.tailNone': 'No se muestra ninguna salida.',
        'change.merge.tailLong': 'La última línea de la salida es demasiado larga para mostrarla.',
        'change.merge.tailWithheld':
          'No se pudo hacer segura la salida para mostrarla, así que no se muestra ninguna.',
      },
    },
  ],
});

export const mergeLocale = () =>
  /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '')
    ? 'es'
    : 'en';
export const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(mergeLocale(), key, values);
