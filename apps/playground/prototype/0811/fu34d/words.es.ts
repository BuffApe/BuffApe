import type en from './words.en.ts';
export default {
  'fu34.drawn': 'Boceto · plan guardado de ejemplo · solo lectura',
  'fu34.title': 'Lee el plan completo',
  'fu34.lead': 'Abre un cambio y su recorrido para ver lo guardado, incluido lo que puede fallar.',
  'fu34.change': 'Cambio',
  'fu34.journey': 'Recorrido',
  'fu34.changeTitle': 'Explicar una cancelación tardía',
  'fu34.journeyTitle': 'Cancelar demasiado tarde → llamar a la tienda',
  'fu34.openChange': 'Leer C-001',
  'fu34.closeChange': 'Cerrar C-001',
  'fu34.openJourney': 'Leer el recorrido',
  'fu34.closeJourney': 'Cerrar el recorrido',
  'fu34.goal': 'Objetivo',
  'fu34.scope': 'Alcance',
  'fu34.screens': 'Pantallas',
  'fu34.data': 'Datos',
  'fu34.steps': 'Pasos',
  'fu34.checks': 'Comprobaciones',
  'fu34.base': 'Estado inicial',
  'fu34.alternate': 'Ruta alternativa',
  'fu34.failure': 'Ruta de fallo',
  'fu34.end': 'Estado final',
  'fu34.missing':
    'No se guardó en este ejemplo: {sections}. Esas secciones se omiten a continuación.',
  'fu34.readOnly':
    'Contenido guardado, de solo lectura. Abrir una tarjeta no cambia nada en el producto.',
  'fu34.goalCopy':
    'Ayudar al cliente a entender por qué ya no puede cancelar en línea y cómo consultar a la tienda.',
  'fu34.scopeCopy':
    'Mostrar el plazo de cancelación y los datos de contacto de la tienda. Llamar no cancela un pedido automáticamente.',
  'fu34.screensCopy':
    'Detalles del pedido · mensaje de cancelación tardía · contacto de la tienda.',
  'fu34.dataCopy':
    'Leer el estado del pedido, el plazo de cancelación y el teléfono de la tienda. Sin nuevos registros ni cambios en los pagos.',
  'fu34.changeStep1': 'Mostrar por qué ya no se puede cancelar en línea.',
  'fu34.changeStep2':
    'Ofrecer el teléfono guardado de la tienda y explicar que el pedido sigue confirmado hasta que la tienda acepte.',
  'fu34.check1': 'Una cancelación tardía muestra el motivo y el contacto correcto de la tienda.',
  'fu34.check2': 'Abrir el contacto nunca cambia el estado del pedido.',
  'fu34.baseCopy':
    'El cliente tiene un pedido confirmado. El plazo para cancelar en línea ya pasó; la tienda tiene un teléfono guardado.',
  'fu34.journeyStep1': 'El cliente abre el pedido confirmado y elige Cancelar.',
  'fu34.journeyStep2':
    'Los detalles explican que el plazo terminó e indican cómo llamar a la tienda.',
  'fu34.journeyStep3':
    'El cliente llama a la tienda fuera de la aplicación para preguntar si aún puede cancelar.',
  'fu34.alternateCopy':
    'La tienda acepta y registra la cancelación. El cliente ve entonces el pedido cancelado.',
  'fu34.failureCopy':
    'La tienda no contesta o rechaza la solicitud. Mantener el pedido confirmado; no mostrar una cancelación exitosa.',
  'fu34.endCopy':
    'Llamar por sí solo deja el pedido confirmado. Solo la cancelación registrada por la tienda lo cambia a cancelado.',
  'fu34.longCopy':
    'El cliente puede estar revisando un pedido grande con varias instrucciones de recogida. Mantén la explicación del plazo junto al contacto para que entienda el siguiente paso sin buscar otra pantalla. El pedido guardado permanece visible; leer este plan no envía ninguna solicitud.',
  'fu34.mock': 'Estados de ejemplo y recorrido de lectura',
  'fu34.state.closed': 'Tarjetas cerradas',
  'fu34.state.complete': 'Detalles completos guardados',
  'fu34.state.partial': 'Detalles guardados en parte',
  'fu34.state.long': 'Texto y rutas largos',
  'fu34.play': 'Repetir la apertura de las tarjetas',
  'fu34.next': 'Siguiente paso de lectura',
  'fu34.progress': 'Paso {at} de {total}',
} satisfies Record<keyof typeof en, string>;
