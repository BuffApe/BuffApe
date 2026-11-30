import { workbenchApprovalCopy } from '@buffcore/contracts/workbench';

export const es = {
  ...workbenchApprovalCopy.es,
  'places.person':
    'Solo la persona que inició sesión y tiene permiso para aprobar destinos puede aprobarlos en Trabajo.',
  'places.change': 'Este cambio no está en el plan.',
  'places.branch':
    'Abre la rama del cambio en su espacio de trabajo de Studio antes de aprobar los destinos.',
  'places.none': 'Este cambio no tiene destinos pendientes de aprobación.',
  'places.stale': 'Los destinos cambiaron. Revisa la tarjeta actualizada antes de aprobarlos.',
  'places.uncommitted':
    'plan/places.json tiene cambios sin guardar en un commit. Revisa git diff HEAD -- plan/places.json y luego restáuralo con git checkout -- plan/places.json o crea un commit desde una terminal.',
  'places.link':
    'plan/places.json o un directorio bajo la raíz del producto es un enlace. Usa un archivo y un directorio normales antes de aprobar o comprobar destinos.',
  'places.rule':
    'La aprobación registrada para los datos personales que {extension} envía a {host} usa una regla distinta. Esta compilación sigue la regla del producto en plan/approvals.md, o su valor predeterminado de una persona. Ejecuta ape extension approve-places y guarda plan/places.json en un commit.',
  'places.record':
    'plan/places.json no es un registro válido de aprobaciones de destinos. Corrígelo antes de aprobar o comprobar destinos.',
  'places.identity': 'Configura git config user.email antes de aprobar destinos.',
  'places.unknown': 'Ningún permiso declara que {extension} envíe datos a {host}.',
  'places.missing':
    '{extension} envía datos personales a {host} sin una aprobación vigente. Ejecuta ape extension approve-places y guarda plan/places.json en un commit.',
  'places.terminal':
    'Una persona debe aprobar estos destinos en una terminal con ape extension approve-places, o en el estudio. Las opciones no pueden aprobarlos.',
  'places.question': '¿Apruebas estos nuevos destinos de datos personales? Escribe yes: ',
  'places.declined': 'No se aprobó ningún destino.',
  'places.saved': 'Tu aprobación de destinos se guardó en plan/places.json.',
  'places.waiting':
    'Tu firma está registrada; la aprobación de destinos aún necesita a las otras personas indicadas en su regla.',
  'places.command': 'Pedir a una persona que apruebe cada destino pendiente de datos personales',
  'places.installYes':
    'Conceder permisos de instalación sin preguntar; los nuevos destinos de datos aún requieren una persona',
  'places.check':
    'Fallar si un destino declarado de datos personales de una extensión no tiene una aprobación vigente',
} as const;
