import type en from './words.en.ts';
export default {
  'fu43.drawn': 'Dibujo · solo datos de ejemplo · detección sin conectar',
  'fu43.title': 'Prepara un agente para este entorno',
  'fu43.lead':
    'Una aplicación instalada no demuestra que su agente de línea de comandos pueda trabajar en este estudio.',
  'fu43.desktop': 'Detección de la aplicación de escritorio: desconocida',
  'fu43.evidence':
    'El estudio aún no tiene una prueba compatible de detección de escritorio. La aplicación que indiques es una observación tuya, no una ubicación verificada de la CLI.',
  'fu43.missing': 'No se encontró el agente de línea de comandos aquí',
  'fu43.missingBody':
    'No se encontró la herramienta de línea de comandos (CLI) en este ejemplo. Se desconoce si la aplicación de escritorio está instalada. Sigue las instrucciones compatibles de instalación de la CLI fuera del estudio; después vuelve y comprueba de nuevo.',
  'fu43.desktopTitle': 'Aplicación de escritorio indicada; CLI no disponible aquí',
  'fu43.desktopBody':
    'Indicaste que tienes la aplicación de escritorio instalada. Eso no confirma una CLI utilizable. Revisa las instrucciones compatibles de la CLI fuera del estudio; este dibujo no inventa una ruta al ejecutable incluido.',
  'fu43.report': 'Tengo la aplicación de escritorio',
  'fu43.nativeTitle': 'Falta la configuración nativa de Windows',
  'fu43.nativeBody':
    'La configuración nativa de Windows no está confirmada en este ejemplo. Tu elección se conserva; aún no puede recibir trabajo.',
  'fu43.nativeStep':
    'Fuera del estudio, sigue la configuración nativa de Windows del agente. Completa tú cualquier paso que requiera permisos de administrador e inicia sesión allí si se solicita. Vuelve a este mismo estudio en este equipo y comprueba de nuevo.',
  'fu43.wslTitle': 'Usar WSL como alternativa',
  'fu43.wslBody':
    'En tu entorno WSL, sigue la configuración compatible de la CLI de Linux del agente e inicia sesión allí si se solicita. Abre el producto y el estudio desde ese entorno y comprueba allí. La disponibilidad en Windows no demuestra disponibilidad en WSL.',
  'fu43.boundary':
    'El estudio no puede solicitar acceso de administrador, instalar herramientas ni iniciar sesión por ti.',
  'fu43.native': 'Usar Windows nativo',
  'fu43.wsl': 'Revisar la alternativa WSL',
  'fu43.path': 'Ruta de configuración',
  'fu43.route.native': 'Windows nativo',
  'fu43.route.wsl': 'WSL',
  'fu43.saved': 'Elección guardada: Codex',
  'fu43.kept':
    'Cambiar de ruta o fallar una comprobación conserva esta elección. No prepara al agente.',
  'fu43.readyTitle': 'Listo en este entorno',
  'fu43.readyBody':
    'Las comprobaciones de ejemplo de detección, configuración e inicio de sesión de la CLI pasaron en el entorno elegido. No se ha ejecutado ningún agente.',
  'fu43.recheck': 'Comprobar disponibilidad de nuevo',
  'fu43.pending': 'Comprobando la disponibilidad de ejemplo…',
  'fu43.failed':
    'La comprobación falló. La disponibilidad es desconocida; tu elección sigue aquí. Revisa la configuración fuera del estudio y vuelve a intentarlo.',
  'fu43.assign': 'Asignar trabajo de ejemplo',
  'fu43.unavailable':
    'La asignación no está disponible hasta que una comprobación confirme la preparación en este entorno.',
  'fu43.assigned': 'Trabajo de ejemplo asignado en memoria. No se inició ningún proceso.',
  'fu43.controls': 'Controles del dibujo',
  'fu43.state.missing': 'Falta la CLI',
  'fu43.state.desktop': 'Escritorio indicado',
  'fu43.state.native': 'Configuración nativa',
  'fu43.state.wsl': 'Alternativa WSL',
  'fu43.state.ready': 'Listo',
  'fu43.state.pending': 'Comprobando',
  'fu43.state.failed': 'Comprobación fallida',
  'fu43.success': 'Simular una comprobación correcta',
  'fu43.failure': 'Simular una comprobación fallida',
  'fu43.play.native': 'Repetir configuración nativa y reintento',
  'fu43.play.wsl': 'Repetir alternativa WSL',
  'fu43.next': 'Siguiente paso de ejemplo',
  'fu43.step': 'Paso de ejemplo {count}',
} satisfies Record<keyof typeof en, string>;
