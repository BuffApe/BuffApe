export const es = {
  'ui.outside.signIn': 'Las fuentes externas requieren iniciar sesión a través del anfitrión.',
  'ui.outside.timeout':
    'El límite de tiempo de la fuente externa debe ser un número entero entre 1 y 30.000 milisegundos.',
  'ui.outside.source':
    'Una fuente externa necesita un nombre en texto sin formato de 1 a 40 caracteres y una función de lectura.',
  'ui.outside.invalid': 'Indica un cambio externo para fusionar.',
  'ui.outside.lockReleased':
    'ape studio: el anfitrión no había terminado su fusión externa de {change} {ms} ms después del plazo de su respuesta; la cola de fusiones vuelve a estar libre.',
  'ui.outside.unavailable': 'No hay fuentes externas disponibles.',
  'ui.title': 'Estudio de {name}',
  'ui.theme.refused': 'El estudio no puede iniciarse con este tema ({count} problemas):',
  'ui.theme.shape':
    "tema: no es un tema como studioTheme; créalo con extendStudioTheme('{ key, label, color, … }')",
  'ui.theme.mode': '{mode}: no es uno de los modos del estudio (light, dark, contrast)',
  'ui.theme.name': '{where}: {name} no es un nombre de token (minúsculas, dígitos y guiones)',
  'ui.theme.color': '{where}: {name} debe ser un color #rrggbb, rgb() o rgba()',
  'ui.theme.shadow':
    '{where}: {name} debe ser none, o sombras hechas de longitudes, #colores, rgb() o rgba(), e inset',
  'ui.theme.tokens':
    '{where}: {name} debe ser un color #rrggbb, una longitud, un número o una sombra',
  'ui.theme.number': '{where}: {name} debe ser un número',
  'ui.theme.easing': 'easing: {name} debe ser cuatro números',
  'ui.theme.font':
    'font: {name} debe listar nombres de familia de letras, dígitos, espacios, guiones y guiones bajos',
  'ui.theme.key': 'key: debe tener de 1 a 64 letras, dígitos, guiones o guiones bajos',
  'ui.theme.label': 'label: debe ser una sola línea de texto',
  'ui.theme.allow':
    'allow: el tema de un anfitrión solo puede apartar las comprobaciones propias del estudio (control-edges, status-words)',
  'ui.gitBusy':
    'Git está ocupado: el turno de un agente cambió los ajustes de git, y la revisión tras el turno los restaurará. Inténtalo de nuevo cuando termine el turno.',
  'ui.request.invalid': 'El estudio no admite esta solicitud.',
  'ui.address.local': 'Solo la dirección de este equipo abre el estudio.',
  'ui.studio': 'Abrir el estudio con datos reales (vista previa)',
};
