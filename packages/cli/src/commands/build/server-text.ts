import { createI18n } from '@buffcore/i18n';
import { en } from './server-text.en.ts';

const es: typeof en = {
  'build.server.docker':
    'Docker no está en marcha: inicia Docker Desktop (o el servicio Docker) y ejecuta ape build server otra vez.',
  'build.server.changed':
    'Los archivos modificados desde ese commit se quedan aquí: deploy solo envía commits.',
  'build.server.name': '{name} no es un nombre aceptado por setup.',
  'build.server.inspect': 'No se pudo leer el ID de la imagen {image}.',
  'build.server.made': 'Imagen creada {image}: {id}',
  'build.server.flags': '--local, --builder y --simulator son solo para ape build ios.',
  'build.server.platformOnly': '--platform es solo para ape build server.',
  'build.server.platform': 'solo server: la plataforma de la imagen (predeterminada: linux/amd64)',
  'build.targets': 'web (predeterminado), android, ios o server',
  'build.description':
    'Compila el producto del commit actual en dist/build-<commit>/: web (la aplicación web y la consola), android (un APK, en Docker) o ios (la nube de BuffApe, el servicio de Expo o tu propio Mac: --builder); server crea imágenes Docker sin enviarlas',
  'build.notListed':
    '{platform} no está en las plataformas de este producto: ejecuta ape enable {platform} --id <dominio.inverso.id>',
  'build.nounIos': 'ID de paquete de iOS',
  'build.nounAndroid': 'nombre del paquete de Android',
  'build.placeholder':
    '{name} sigue siendo {id}: un ID de tienda no puede cambiar tras la primera publicación. Ejecuta ape enable {platform} --id <dominio.inverso.id>',
  'build.noId':
    '{name} no está definido en apps/app/app.json: un ID de tienda no puede cambiar tras la primera publicación. Ejecuta ape enable {platform} --id <dominio.inverso.id>',
  'build.unknown': 'No existe la compilación "{name}": ape build web, android, ios o server.',
};

// Developer tools speak English for now (LOCALIZATION.md); keep their catalogs ready.
export const t = createI18n({ catalogs: [{ en, es }] }).forLocale('en');
