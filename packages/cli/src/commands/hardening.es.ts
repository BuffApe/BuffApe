import type { en } from './hardening.en.ts';

export const es: typeof en = {
  'hardening.refused':
    'buffcore.config.ts activa hardening.refuseDebugOptions, y el NODE_OPTIONS de {where} lleva opciones de depuración o de volcado de Node, o una palabra con comillas o barra invertida ({found}): Node lo lee antes de ejecutar código, así que no se inició nada. Quítalas y vuelve a ejecutar esto.',
};
