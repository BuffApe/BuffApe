export const es = {
  'fresh.review':
    'Eres un revisor nuevo, no el agente que escribió este paso. Sigue AGENTS.md. Solo lectura: no cambies ningún archivo ni ejecutes ningún comando. El paso: {step}. Sus archivos: {files}. Los archivos de los pasos anteriores: {earlier}. Lee los archivos del paso; de los archivos de los pasos anteriores, lista primero los encabezados de cada uno (las líneas que empiezan por «## ») y lee solo las secciones de las que depende este paso. Después revisa el paso frente al resumen, los pasos anteriores y las reglas del producto en AGENTS.md: qué falta, qué contradice un paso anterior, qué rompe una regla. Responde solo con un objeto JSON, sin nada antes ni después, con esta forma:',
  'fresh.reviewLimit':
    'Como mucho siete hallazgos, cada uno una frase sencilla dirigida a la persona, que no es técnica, con las palabras de su propio producto, sin números del plan (como C-013 o J17), nombres de archivo ni palabras de ingeniería: qué está mal y cómo arreglarlo; una lista vacía cuando el paso se sostiene. Deja fuera lo que solo la persona puede hacer (confirmar, aprobar, decidir o responder una pregunta abierta): la persona confirma el paso con el propio botón de la página.',
  'fresh.example': 'Una frase a la persona: qué está mal y cómo arreglarlo.',
  'fresh.secret':
    'La respuesta del turno nuevo citaba un valor de {file}, así que el estudio la descartó.',
  'fresh.againRunning':
    'El agente todavía está trabajando en este paso. Vuelve a revisarlo cuando termine.',
  'fresh.replaced': 'Una revisión más reciente de este paso reemplazó estas sugerencias.',
  'fresh.againOff': 'La segunda revisión está desactivada en los ajustes de los agentes.',
  'fresh.againAgent':
    'La segunda revisión solo lee un paso que Claude Code planifica en su propio chat.',
  'fresh.againClosing': 'El estudio se está cerrando.',
  'fresh.fix': 'Arregla {count, plural, one {esto} other {estas # cosas}} de la segunda revisión:',
  'fresh.autoLeft': 'Autopilot te dejó los hallazgos de la segunda revisión: {reason}',
  'fresh.autoOff': 'el nivel ya no es Autopilot.',
  'fresh.autoEmail': 'no se pudo leer el correo de Git de este equipo (git config user.email).',
  'fresh.autoFailed':
    'El arreglo de Autopilot para la segunda revisión no terminó, así que sus hallazgos te esperan.',
  'fresh.autoTaken': 'Autopilot ya envió estos hallazgos al chat del paso.',
  'fresh.none': 'ninguno aún',
  'fresh.critique':
    'Sigue AGENTS.md y la habilidad ape-critique: lee primero .claude/skills/ape-critique/SKILL.md, porque este turno no carga habilidades por sí solo. Eres el agente nuevo que pide: no dibujaste estas escenas, así que lee el repositorio y la captura completa que pasó ({report}), no el relato de nadie sobre ellas. Solo lectura: no cambies ningún archivo; puedes ejecutar exactamente `pnpm ape design check` y `pnpm ape i18n check`. En este turno nuevo del estudio no escribes design/critique.md: responde con el Markdown completo del informe con la forma de la habilidad (desde “# Critique” con Scores, las siete dimensiones, Keep, Fix y Quick wins) y nada más, y el estudio escribe el archivo.',
};
