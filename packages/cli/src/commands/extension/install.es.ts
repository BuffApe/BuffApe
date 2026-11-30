export const es = {
  'extension.config.literal': 'No se puede leer {part} en buffcore.config.ts como un literal.',
  'extension.migrate.option':
    'omite la aplicación de migraciones (ejecuta ape migrate cuando quieras aplicarlas)',
  'extension.migrate.skipped': 'Se omitieron las migraciones. Ejecuta ape migrate para aplicarlas.',
  'extension.migrate.failed': 'La migración falló.',
  'extension.migrate.clash': 'La migración {id} la reclaman tanto {first} como {second}.',
  'extension.migrate.rename':
    'Si es la misma extensión con otro nombre, registra el nuevo nombre: ejecuta `{sql}` en la base de datos; si no, quita uno de los dos paquetes.',
  'extension.remove.missing':
    'Carga {owner} como {key} antes de quitarlo para que ape pueda comprobar sus tablas.',
  'extension.install.failed': 'pnpm install falló: {reason}',
  'extension.install.output': 'consulta su salida arriba.',
  'extension.add.installFailed':
    'La instalación de {name} falló: {reason}. Se restauraron apps/api/package.json y pnpm-lock.yaml.',
  'extension.add.notInstalled':
    'No se instaló {name}: comprueba su nombre y vuelve a ejecutar ape add.',
};
