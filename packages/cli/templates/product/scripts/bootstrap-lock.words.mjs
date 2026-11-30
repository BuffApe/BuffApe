const en = {
  saved: 'Saved the first bootstrap lockfile.',
  identity:
    'Bootstrap finished, but the lockfile was not saved: Git needs your identity. Set git config user.name and git config user.email.',
  refused:
    'Bootstrap finished, but Git did not save the lockfile. Check your hooks and Git settings.',
  widened:
    'Bootstrap finished, but a Git hook added other files to the lockfile commit. The commit was undone; your files and staging were kept. Check your hooks before saving manually.',
  manual:
    'To save only the lockfile, run: git add -- pnpm-lock.yaml && git commit --only -m "chore: save bootstrap lockfile" -- pnpm-lock.yaml',
};
const es = {
  saved: 'Se guardó el archivo de bloqueo del primer arranque.',
  identity:
    'El arranque terminó, pero no se guardó el archivo de bloqueo: Git necesita tu identidad. Configura git config user.name y git config user.email.',
  refused:
    'El arranque terminó, pero Git no guardó el archivo de bloqueo. Revisa los hooks y la configuración de Git.',
  widened:
    'El arranque terminó, pero un hook de Git añadió otros archivos al commit del archivo de bloqueo. Se deshizo el commit; se conservaron tus archivos y su preparación. Revisa los hooks antes de guardar manualmente.',
  manual:
    'Para guardar solo el archivo de bloqueo, ejecuta: git add -- pnpm-lock.yaml && git commit --only -m "chore: save bootstrap lockfile" -- pnpm-lock.yaml',
};

export function t(key) {
  const locale = process.env.APE_LOCALE ?? process.env.LC_ALL ?? process.env.LANG ?? 'en';
  return (locale.toLowerCase().startsWith('es') ? es : en)[key];
}
