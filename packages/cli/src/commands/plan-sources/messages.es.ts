export const es = {
  'planSources.help': 'Los archivos del plan: lo que una persona trae para planificar',
  'planSources.sourcesHelp': 'Archivos para planificar, guardados en plan/sources/',
  'planSources.addHelp':
    'Copia archivos y carpetas (un .zip se descomprime) a plan/sources/, con sus carpetas',
  'planSources.files':
    'plan/sources/ guarda como mucho {max} archivos; quedarían {count}. No se añadió nada.',
  'planSources.bytes':
    'plan/sources/ guarda como mucho {max} MB; quedarían {size} MB. No se añadió nada.',
  'planSources.path':
    '{path} quedaría fuera de plan/sources/ (.., una ruta absoluta o un enlace). No se añadió nada.',
  'planSources.link': '{path} es un enlace; trae el archivo o la carpeta. No se añadió nada.',
  'planSources.name':
    '{path} tiene un nombre que algunos discos no aceptan (dos puntos, un nombre de dispositivo como CON o NUL, un punto o espacio final, uno de < > " | ? *, un carácter de control o una parte demasiado larga). Cámbialo. No se añadió nada.',
  'planSources.long':
    '{path} tiene una ruta de más de {max} caracteres dentro de plan/sources/. Acórtala. No se añadió nada.',
  'planSources.twice': '{path} aparece dos veces en lo que añadiste. Deja uno. No se añadió nada.',
  'planSources.clash':
    '{path} sería a la vez archivo y carpeta en plan/sources/. Cambia el nombre de uno. No se añadió nada.',
  'planSources.tooLarge':
    'Estos archivos ocupan más de {max} MB en total; plan/sources/ guarda como mucho {max} MB. No se añadió nada.',
  'planSources.missing': '{path} no existe. No se añadió nada.',
  'planSources.zip.path':
    '{path} contiene {entry}, que quedaría fuera de su carpeta. No se añadió nada.',
  'planSources.zip.invalid': '{path} no es un zip que se pueda abrir. No se añadió nada.',
  'planSources.secret':
    '{path}, línea {line}, parece un secreto ({rule}). Quítalo y vuelve a añadir el archivo. No se añadió nada.',
  'planSources.cutNot':
    '{path} solo puede dejarse fuera: lo que parece una clave no se puede quitar con seguridad. No se añadió nada.',
  'planSources.secretFile':
    '{path} es un secreto por su nombre (.env, una clave o un volcado). No se añadió nada.',
  'planSources.added':
    'Se {count, plural, one {añadió # archivo} other {añadieron # archivos}} a plan/sources/:',
  'planSources.kept': 'Guardados, sin leer: {files}',
  'planSources.skipped': 'Omitidos (historial, paquetes y archivos ocultos): {files}',
  'planSources.none': 'No se añadió nada.',
};
