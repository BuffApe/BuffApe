export const es = {
  'structure.control':
    '{row}: esta línea contiene un salto de línea no permitido o un carácter de control. Usa finales de línea LF, CRLF o CR.',
  'structure.source': '{row} ("{text}")',
  'structure.noteShape':
    '{row}: usa notas de texto al inicio de la línea: una letra o cifra, o - / * y un espacio, al menos tres letras o cifras, sin etiquetas HTML y con un máximo de un |.',
  'structure.headerColumn':
    '{row}: usa "{column}" en la columna {number}; el encabezado debe tener exactamente cinco columnas.',
  'structure.extraColumn':
    '{row}: elimina la columna adicional "{column}"; el encabezado debe tener exactamente cinco columnas.',
  'structure.separator':
    '{row}: el separador de la columna "{column}" debe usar guiones y, opcionalmente, dos puntos en los extremos.',
  'structure.before': '{row}: usa solo títulos # y líneas en blanco antes de la tabla.',
  'structure.contiguous':
    '{row}: mantén la tabla en un solo bloque, sin líneas en blanco; pon las notas después de su última fila.',
  'structure.table': 'Usa una tabla de estructura: Section, First screen, Who, Place, Main.',
  'structure.row': 'Fila {number}',
  'structure.fields': '{row}: completa Section, Who y Place en una fila de cinco columnas.',
  'structure.first': '{row} necesita una primera pantalla. Elige dónde se abre esta sección.',
  'structure.key':
    '{row}: {screen} no es una clave de pantalla. Usa su ruta o nombre de pantalla de consola.',
  'structure.unknown':
    '{row}: no se encontró la primera pantalla {screen} en las pantallas del producto.',
  'structure.planned':
    '{row}: {screen} está planificada en {change}, pero ese cambio no la incluye en sus pantallas. Añádela allí o usa una pantalla que ya exista.',
  'structure.repeated':
    '{row}: otra sección tiene este nombre en el mismo lugar para las mismas personas.',
  'structure.main':
    '{row}: Main debe ser yes o no. El orden del archivo ordena las secciones principales.',
  'structure.empty': 'Nombra al menos una sección y su primera pantalla.',
  'structure.notes':
    'Añade notas breves para las pantallas anidadas y su regreso, teléfonos y pantallas anchas.',
  'structure.surfaceMissing':
    'Primero haz el borrador de la estructura; luego elige qué tamaño de pantalla va primero: ordenador o móvil.',
  'structure.surfaceFailed':
    'No se pudo guardar el tamaño de pantalla elegido. Inténtalo de nuevo.',
  'structure.surface':
    '{row}: escribe la línea Surface una vez, antes de la tabla, como Surface: desktop o Surface: phone.',
};
