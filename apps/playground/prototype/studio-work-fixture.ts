// Paired sample labels for the Notes plans. Array order is the plan order.
type Label = readonly [en: string, es: string];
type MilestoneFixture = readonly [name: Label, changes: readonly Label[]];

export const journeyLabels: Record<string, Label> = {
  write: ['Write a note', 'Escribir una nota'],
  find: ['Find a saved note', 'Encontrar una nota guardada'],
  offline: ['Keep a draft offline', 'Conservar un borrador sin conexión'],
  access: ['Sign in again', 'Volver a iniciar sesión'],
  reading: ['Read with larger text', 'Leer con texto más grande'],
  language: ['Use another language', 'Usar otro idioma'],
  privacy: ['Manage my data', 'Gestionar mis datos'],
  support: ['Get help with a note', 'Recibir ayuda con una nota'],
};

export const milestoneFixtures: readonly MilestoneFixture[] = [
  [
    ['First notes', 'Primeras notas'],
    [
      ['Start a blank note', 'Empezar una nota en blanco'],
      ['Save a note', 'Guardar una nota'],
      ['Open a saved note', 'Abrir una nota guardada'],
      ['Read notes newest first', 'Leer primero las notas recientes'],
      ['Show when a note was saved', 'Mostrar cuándo se guardó una nota'],
      ['Return to the list after saving', 'Volver a la lista al guardar'],
    ],
  ],
  [
    ['Account basics', 'Funciones básicas de la cuenta'],
    [
      ['Sign in with an email code', 'Iniciar sesión con un código por correo'],
      ['Sign out on a shared device', 'Cerrar sesión en un dispositivo compartido'],
      ['Show notes for the signed-in account', 'Mostrar las notas de la cuenta activa'],
      ['Send a fresh sign-in code', 'Enviar un código de acceso nuevo'],
      ['Keep the note open during sign-in', 'Mantener la nota abierta al iniciar sesión'],
    ],
  ],
  [
    ['Search and drafts', 'Búsqueda y borradores'],
    [
      ['Search inside notes', 'Buscar dentro de las notas'],
      ['Recover an unsaved draft', 'Recuperar un borrador sin guardar'],
      ['Save a draft offline', 'Guardar un borrador sin conexión'],
      ['Retry a save when back online', 'Reintentar el guardado al volver a tener conexión'],
      ['Show when a note is still saving', 'Mostrar que una nota se está guardando'],
      ['Highlight matching words', 'Resaltar las palabras encontradas'],
      ['Clear the search', 'Borrar la búsqueda'],
      ['Find notes with accented words', 'Encontrar notas con palabras acentuadas'],
      ['Show notes when a search is empty', 'Mostrar las notas cuando no hay búsqueda'],
      ['Keep the search when a note closes', 'Conservar la búsqueda al cerrar una nota'],
      ['Keep two drafts open separately', 'Mantener abiertos dos borradores por separado'],
      ['Restore a draft after sign-in', 'Restaurar un borrador al iniciar sesión'],
      ['Show which notes are on this device', 'Mostrar qué notas están en este dispositivo'],
      ['Find a note by its title', 'Buscar una nota por su título'],
    ],
  ],
  [
    ['Reading at any size', 'Lectura a cualquier tamaño'],
    [
      ['Wrap long note titles', 'Distribuir los títulos largos en varias líneas'],
      ['Read saved notes with larger text', 'Leer las notas guardadas con texto más grande'],
      ['Keep the save button in view', 'Mantener visible el botón Guardar'],
      ['Follow the device text size', 'Usar el tamaño de texto del dispositivo'],
      ['Read note dates with a screen reader', 'Leer las fechas con un lector de pantalla'],
      ['Keep focus when the list updates', 'Conservar el foco al actualizar la lista'],
    ],
  ],
  [
    ['Spanish', 'Español'],
    [
      ['Choose Spanish in settings', 'Elegir español en ajustes'],
      ['Show note dates in Spanish', 'Mostrar las fechas en español'],
      ['Translate sign-in messages', 'Traducir los mensajes de acceso'],
      ['Remember the chosen language', 'Recordar el idioma elegido'],
      ['Translate save and retry messages', 'Traducir los mensajes de guardado y reintento'],
      ['Use the chosen language in email', 'Usar el idioma elegido en el correo'],
    ],
  ],
  [
    ['Suggested titles', 'Títulos sugeridos'],
    [
      ['Suggest a title from a note', 'Sugerir un título a partir de la nota'],
      ['Keep the title a member wrote', 'Conservar el título escrito por la persona'],
      ['Show when a title is being suggested', 'Mostrar cuándo se está sugiriendo un título'],
      ['Save when suggestions are unavailable', 'Guardar cuando no hay sugerencias'],
      ['Suggest titles in the note’s language', 'Sugerir títulos en el idioma de la nota'],
      ['Turn off title suggestions', 'Desactivar las sugerencias de títulos'],
    ],
  ],
  [
    ['Help with missing notes', 'Ayuda con notas extraviadas'],
    [
      ['Report a missing note', 'Informar de una nota extraviada'],
      ['Find the account from a help request', 'Encontrar la cuenta desde una solicitud'],
      ['See the last time a note synced', 'Ver cuándo se sincronizó una nota por última vez'],
      ['Show when a help request was received', 'Mostrar cuándo se recibió una solicitud'],
      ['Read a reply from support', 'Leer una respuesta de soporte'],
      ['Close a resolved help request', 'Cerrar una solicitud resuelta'],
    ],
  ],
  [
    ['Privacy controls', 'Controles de privacidad'],
    [
      ['Show where notes are stored', 'Mostrar dónde se guardan las notas'],
      ['Explain what title suggestions read', 'Explicar qué leen las sugerencias de títulos'],
      ['Review saved privacy choices', 'Revisar las opciones de privacidad guardadas'],
      ['Clear recent searches', 'Borrar las búsquedas recientes'],
      [
        'Remove account data from this device',
        'Eliminar de este dispositivo los datos de la cuenta',
      ],
      ['Confirm a privacy change by email', 'Confirmar por correo un cambio de privacidad'],
    ],
  ],
  [
    ['Long notes', 'Notas largas'],
    [
      ['Keep the reading position', 'Conservar la posición de lectura'],
      ['Preserve paragraph breaks', 'Conservar los saltos de párrafo'],
      ['Open a long note on a phone', 'Abrir una nota larga en un teléfono'],
      ['Copy part of a note', 'Copiar parte de una nota'],
      ['Return to the start of a long note', 'Volver al inicio de una nota larga'],
    ],
  ],
  [
    ['A new device', 'Un dispositivo nuevo'],
    [
      ['Show recently signed-in devices', 'Mostrar los dispositivos con acceso reciente'],
      ['Verify a sign-in on a new phone', 'Verificar el acceso en un teléfono nuevo'],
      ['Remove a device from the account', 'Quitar un dispositivo de la cuenta'],
      ['Show notes while syncing finishes', 'Mostrar las notas mientras se sincronizan'],
      ['Warn before leaving with a local draft', 'Avisar antes de salir con un borrador local'],
    ],
  ],
  [
    ['Note dates', 'Fechas de las notas'],
    [
      ['Use the device time zone', 'Usar la zona horaria del dispositivo'],
      ['Group notes saved on the same day', 'Agrupar las notas guardadas el mismo día'],
      ['Show dates from last year', 'Mostrar las fechas del año pasado'],
      ['Find notes from a chosen month', 'Buscar notas de un mes elegido'],
      ['Refresh the date after midnight', 'Actualizar la fecha después de medianoche'],
    ],
  ],
  [
    ['Slow connections', 'Conexiones lentas'],
    [
      ['Keep writing during a slow save', 'Seguir escribiendo mientras se guarda la nota'],
      ['Show when saving takes longer', 'Avisar cuando el guardado tarda más'],
      ['Avoid saving a note twice', 'Evitar guardar una nota dos veces'],
      ['Open recently read notes offline', 'Abrir sin conexión las notas leídas recientemente'],
      ['Resume syncing after a restart', 'Reanudar la sincronización tras reiniciar'],
    ],
  ],
  [
    ['Search results', 'Resultados de búsqueda'],
    [
      ['Show a phrase around each match', 'Mostrar una frase alrededor de cada coincidencia'],
      ['Find notes with more than one word', 'Encontrar notas con más de una palabra'],
      ['Clear old results when the query changes', 'Borrar los resultados al cambiar la búsqueda'],
      ['Keep the most recent matches first', 'Mostrar primero las coincidencias recientes'],
      ['Explain when nothing matches', 'Explicar cuándo no hay coincidencias'],
    ],
  ],
  [
    ['Reading preferences', 'Preferencias de lectura'],
    [
      ['Read in dark mode', 'Leer en modo oscuro'],
      ['Follow the device appearance', 'Seguir la apariencia del dispositivo'],
      ['Keep text legible in high contrast', 'Mantener el texto legible con alto contraste'],
      ['Remember reading preferences', 'Recordar las preferencias de lectura'],
      ['Preview the chosen text size', 'Previsualizar el tamaño de texto elegido'],
    ],
  ],
  [
    ['Keyboard access', 'Acceso con teclado'],
    [
      ['Move through notes with the keyboard', 'Recorrer las notas con el teclado'],
      ['Return focus to the note just read', 'Devolver el foco a la nota recién leída'],
      ['Reach the editor from the list', 'Llegar al editor desde la lista'],
      ['Dismiss the search with Escape', 'Cerrar la búsqueda con Escape'],
      ['Announce when a note finishes saving', 'Anunciar cuándo termina de guardarse una nota'],
    ],
  ],
  [
    ['Sign-in recovery', 'Recuperación del acceso'],
    [
      ['Explain when a sign-in code expires', 'Explicar cuándo caduca un código de acceso'],
      ['Change an address entered by mistake', 'Corregir una dirección introducida por error'],
      [
        'Keep the sign-in form after a failed request',
        'Conservar el formulario si falla la solicitud',
      ],
      ['Show where the sign-in code was sent', 'Mostrar adónde se envió el código de acceso'],
      ['Confirm the email address', 'Confirmar la dirección de correo'],
      ['Return to the note after recovery', 'Volver a la nota después de recuperar el acceso'],
    ],
  ],
  [
    ['Language details', 'Detalles de idioma'],
    [
      [
        'Sort Spanish search results consistently',
        'Ordenar de forma uniforme los resultados en español',
      ],
      [
        'Wrap long translated buttons',
        'Distribuir los textos largos de los botones en varias líneas',
      ],
      ['Switch language while editing a draft', 'Cambiar de idioma al editar un borrador'],
      ['Format the number of notes by language', 'Dar formato al número de notas según el idioma'],
      ['Keep regional date formats', 'Conservar los formatos regionales de fecha'],
    ],
  ],
  [
    ['Download my notes', 'Descargar mis notas'],
    [
      ['Request a copy of my notes', 'Solicitar una copia de mis notas'],
      ['Show when the copy is ready', 'Mostrar cuándo está lista la copia'],
      ['Preserve line breaks in a download', 'Conservar los saltos de línea en una descarga'],
      ['Download the copy from settings', 'Descargar la copia desde ajustes'],
      ['Request a new copy after expiry', 'Solicitar otra copia cuando caduque'],
    ],
  ],
  [
    ['Draft recovery', 'Recuperación de borradores'],
    [
      [
        'Explain when a draft is only on this device',
        'Explicar cuándo un borrador está solo en este dispositivo',
      ],
      ['Restore the most recent draft', 'Restaurar el borrador más reciente'],
      [
        'Keep both copies after a sync conflict',
        'Conservar ambas copias tras un conflicto de sincronización',
      ],
      ['Confirm before discarding a draft', 'Confirmar antes de descartar un borrador'],
      ['Show the last saved draft time', 'Mostrar la hora del último guardado del borrador'],
    ],
  ],
  [
    ['Support follow-up', 'Seguimiento de soporte'],
    [
      ['Add a message to a help request', 'Añadir un mensaje a una solicitud'],
      ['Show open help requests', 'Mostrar las solicitudes abiertas'],
      ['Find a previous reply', 'Encontrar una respuesta anterior'],
      ['Explain who can see a request', 'Explicar quién puede ver una solicitud'],
      ['Reopen a request after a reply', 'Reabrir una solicitud después de una respuesta'],
    ],
  ],
  [
    ['Close an account', 'Cerrar una cuenta'],
    [
      ['Offer a download before closing', 'Ofrecer una descarga antes de cerrar la cuenta'],
      ['Confirm which account will close', 'Confirmar qué cuenta se cerrará'],
      ['Check for drafts still on the device', 'Comprobar si quedan borradores en el dispositivo'],
      ['Show when the account was closed', 'Mostrar cuándo se cerró la cuenta'],
      ['Clear notes from the signed-out device', 'Borrar las notas del dispositivo sin sesión'],
    ],
  ],
  [
    ['A large note list', 'Una lista extensa de notas'],
    [
      ['Load older notes as needed', 'Cargar las notas antiguas cuando hagan falta'],
      ['Keep the list position after reading', 'Conservar la posición de la lista después de leer'],
      ['Find a note after a long gap', 'Encontrar una nota después de mucho tiempo'],
      [
        'Refresh the list after saving elsewhere',
        'Actualizar la lista tras guardar en otro dispositivo',
      ],
      ['Show when all notes have loaded', 'Mostrar cuándo se han cargado todas las notas'],
    ],
  ],
];
