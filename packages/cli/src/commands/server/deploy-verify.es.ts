import type { en } from './deploy-verify.en.ts';

export const es: typeof en = {
  'deploy.verify.none':
    'Este producto no tiene un script verify, así que la comprobación completa no se ejecuta antes del envío (un producto anterior a ella); se ejecuta su lint en su lugar.',
  'deploy.verify.start':
    'Ejecutando pnpm verify, la comprobación completa, en el commit que se va a enviar...',
  'deploy.verify.failed':
    'Despliegue rechazado: pnpm verify falló (código de salida {code}); su salida, más arriba, nombra la comprobación que falló, como lint. No se compiló ni envió nada.',
  'deploy.verify.tasks':
    'Despliegue rechazado: pnpm verify falló. Comprobaciones que fallan: {tasks}. No se compiló ni envió nada.',
};
