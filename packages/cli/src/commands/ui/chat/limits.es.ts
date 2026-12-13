import type { en } from './limits.en.ts';

export const es: Record<keyof typeof en, string> = {
  'limits.secrets':
    '`{part}` no está permitido aquí: llega a una carpeta de accesos o claves. Trabaja sin ella.',
  'limits.deploy': '`{part}` no está permitido aquí: solo una persona publica, desde el estudio.',
  'limits.push':
    '`{part}` no está permitido aquí: el estudio guarda y comparte el trabajo, no el agente.',
  'limits.settings':
    '`{part}` no está permitido aquí: los ajustes de producción quedan en manos de una persona.',
  'limits.publish':
    '`{part}` no está permitido aquí: publicar un paquete queda en manos de una persona, desde su propia terminal.',
  'limits.release':
    '`{part}` no está permitido aquí: publicar una versión queda en manos de una persona, desde su propia terminal.',
  'limits.approval':
    '`{part}` no está permitido aquí: los registros de aprobación (`prototype/versions/`) solo los escribe el estudio, cuando una persona aprueba.',
  'limits.commit':
    '`{part}` no está permitido aquí: en Piloto automático el estudio guarda el trabajo de un paso de diseño; el agente no hace commits.',
  'limits.consent':
    '`{part}` no está permitido aquí: la persona responde a compartir el uso, la carta y los informes de problemas en el propio estudio.',
  'limits.download': '`{part}` descarga de la red: la persona debe permitirlo, y no lo hizo.',
  'limits.unsure.mention':
    'Este comando menciona `{mention}` y el estudio no pudo saber si lo ejecuta: la persona debe permitirlo, y no lo hizo.',
  'limits.unsure.pattern':
    'Este comando usa un patrón que podría llegar a `{mention}`; el estudio no pudo saberlo: la persona debe permitirlo, y no lo hizo. Nombra los archivos que necesitas.',
  'limits.unsure.budget':
    'Este comando es demasiado largo o anidado para que el estudio lo lea: la persona debe permitirlo, y no lo hizo. Ejecuta comandos más cortos, de uno en uno.',
  'limits.unsure.heredoc':
    'Un here-document de este comando nunca llega a su línea final, así que el estudio no pudo saber qué se ejecuta después: la persona debe permitirlo, y no lo hizo.',
  'limits.unsure.stdin':
    'Este comando pasa a un shell o intérprete su script por la entrada estándar, que el estudio no puede leer: la persona debe permitirlo, y no lo hizo. Ejecuta el comando directamente.',
  'limits.unsure.expression':
    '`Invoke-Expression` (`iex`) ejecuta texto como comando, así que el estudio no pudo saber qué ejecuta: la persona debe permitirlo, y no lo hizo.',
  'limits.never.mention':
    'Este comando menciona `{mention}` y el estudio no pudo saber si lo ejecuta, así que no se ejecutó. Escribe el comando de forma que claramente no lo haga, o busca con tus herramientas de archivos.',
  'limits.never.pattern':
    'Este comando usa un patrón que podría llegar a `{mention}` y el estudio no pudo saberlo, así que no se ejecutó. Nombra los archivos que necesitas.',
  'limits.never.unread':
    'El estudio no pudo leer lo que ejecuta este comando (un script por la entrada estándar, un here-document sin final, `Invoke-Expression` o un comando demasiado largo o anidado para leerlo), así que no se ejecutó. Escribe el script en un archivo y ejecuta el archivo.',
  'limits.never.download':
    '`{part}` descarga de la red, y este producto omite las solicitudes de permiso, así que no se ejecutó: no se pregunta a nadie y el estudio no puede saber dónde guarda su archivo una descarga. Sigue de otra forma: lee una página web con tu herramienta web (WebFetch), prueba el servidor del producto con sus pruebas o con un archivo de script que escribas y ejecutes, y busca un archivo que necesites con tus herramientas de archivos.',
  'limits.never.asked':
    '`{parts}` espera el visto bueno de una persona, y este producto omite las solicitudes de permiso, así que no se ejecutó. Haz el trabajo de otra forma.',
  'limits.never.unplaced':
    'El estudio no pudo saber dónde escribe este comando (después de un `cd` que no puede seguir, como `cd $DIR`, `cd ~` o `popd`, o en una ruta guardada en una variable como `$S`), así que no se ejecutó. Vuelve a ejecutarlo con cada carpeta y ruta escritas completas, o haz el cambio con tus herramientas de archivos.',
  'limits.outside': '`{parts}` no está permitido aquí; ejecuta `{allowed}` solo.',
  'limits.refused': 'La persona no permitió `{parts}`. Haz el trabajo de otra forma, o pregúntale.',
  'limits.unreadable': 'El estudio no pudo leer esta llamada, así que no se ejecutó.',
  'limits.ended': 'Nadie respondió a tiempo, así que `{parts}` no se ejecutó.',
};
