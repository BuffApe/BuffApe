import type { en } from './plan-extensions.en.ts';

export const es: Record<keyof typeof en, string> = {
  'planExtensions.kind':
    '"{kind}" no es un tipo. Escriba uno de: use, improve, build to share, request, product only (como "- build to share: <nombre> - <por qué>")',
  'planExtensions.form':
    'no tiene la forma "- <tipo>: <nombre> - <por qué>", con "(extra: <costo>)" al final cuando se construye para compartir',
};
