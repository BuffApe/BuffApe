import type { en } from './share.en.ts';

export const es: Record<keyof typeof en, string> = {
  'share.new.command':
    'Empieza una extensión construida para compartir en este producto: packages/<clave> con sus propias tablas, palabras neutras, pruebas en su propio producto pequeño y su guía',
  'share.new.key':
    'La clave son letras minúsculas y dígitos, empezando por una letra (sms, invoices2)',
  'share.new.product': 'Ejecútelo en un producto: aquí no hay buffcore.config.ts',
  'share.new.exists': '{path} ya existe: elija otra clave, o siga construyendo esa',
  'share.new.made':
    'Empezada {path} ({name}). Instálela con pnpm ape add ./{path}; sus pruebas corren con las del producto, y pnpm ape check compatible ./{path} la comprueba como lo hará el catálogo.',
  'share.pack.command':
    'Escribe un paquete de envío para el catálogo que nombra el producto: el paquete, su informe de comprobaciones y el escaneo. Nunca publica ni llama a la red',
  'share.pack.out': 'la carpeta donde va el paquete (por defecto .ape/pack)',
  'share.pack.missing': 'No hay extensión en {path} (pnpm ape extension new <clave> empieza una)',
  'share.pack.refused':
    'No empaquetada: {count, plural, one {# hallazgo} other {# hallazgos}} que quitar antes (cada uno nombrado, nunca su valor):',
  'share.pack.secret': '{file}:{line}: un secreto ({rule})',
  'share.pack.secretFile': '{file}: un archivo de secretos o datos, por su nombre',
  'share.pack.email': '{file}:{line}: una dirección de correo que parece real (use example.com)',
  'share.pack.phone':
    '{file}:{line}: un número de teléfono que parece real (use 555-0100 a 555-0199)',
  'share.pack.name':
    '{file}:{line}: el nombre del propio producto, "{name}" (las palabras de una extensión no nombran ningún producto)',
  'share.pack.nameFile': '{file}: el nombre del propio producto, "{name}", en su ruta',
  'share.pack.hidden':
    '{file}: un archivo o carpeta oculto, nunca se envía (solo .gitignore, .npmignore y .editorconfig)',
  'share.pack.notText':
    '{file}: no es texto que pack pueda escanear (un archivo comprimido u otro binario); solo se envían texto, imágenes y fuentes',
  'share.pack.outside': 'El paquete va dentro de .ape/pack/ en el producto: {out} no está ahí',
  'share.pack.notBundle': '{path} existe y no es un paquete que escribió pack; muévalo antes',
  'share.new.installed': '{key} ya está instalada: elija otra clave, o sus tablas chocarían',
  'share.new.reserved': '{key} es un nombre que Windows reserva: elija otra clave',
  'share.pack.done':
    'Paquete escrito en {path}, para {catalog}. No se envió nada: una persona lo presenta.',
  'share.pack.noCatalog': 'aún no hay catálogo nombrado en buffcore.config.ts',
  'share.pack.checks': 'Comprobaciones: {state}. El informe es check-report.json.',
  'share.pack.passed': 'pasadas',
  'share.pack.failed': 'aún no pasadas, vea el informe',
  'share.pack.touches': 'Puede tocar: lee {reads}; hosts {hosts}; lugares {places}',
  'share.pack.license': 'Licencia: {license}',
  'share.pack.screens': 'Pantallas: {screens}',
  'share.pack.none': 'ninguno',
};
