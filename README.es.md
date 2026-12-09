<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

<sub><b>CÓDIGO ABIERTO · FULL STACK · SIN ATADURAS</b></sub>

# ¿Qué tan Buff es tu stack?

### El constructor de apps de código abierto con músculo.

Dale a Claude Code, Codex y OpenCode un stack completo sobre el que construir: apps listas para producción para web, iPhone y Android, con un panel de administración para llevarlas. Una sola base de código en TypeScript. Todo tuyo.

<table>
<tr>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/web-dark.svg"><img src=".github/readme/icons/web-light.svg" width="36" height="36" alt=""></picture><br><b>Web</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/mobile-dark.svg"><img src=".github/readme/icons/mobile-light.svg" width="36" height="36" alt=""></picture><br><b>iOS y Android</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/admin-dark.svg"><img src=".github/readme/icons/admin-light.svg" width="36" height="36" alt=""></picture><br><b>Panel de administración</b></td>
<td align="center" width="170"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/servers-dark.svg"><img src=".github/readme/icons/servers-light.svg" width="36" height="36" alt=""></picture><br><b>Tus propios servidores</b></td>
</tr>
</table>

**Tus agentes. Tu código. Tus datos. Tus reglas.**

[Sitio web](https://buffape.com) · [Inicio rápido](#inicio-rápido) · [Documentación](docs/README.md) · [Ejemplo: Reach](https://github.com/buffape/reach) · [Discusiones](https://github.com/buffape/buffape/discussions)

[English](README.md) · [中文](README.zh-CN.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · Español · [Français](README.fr.md) · [Português](README.pt.md) · [Türkçe](README.tr.md) · [Русский](README.ru.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![Licencia](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="El estudio construyendo una pequeña app de tutorías en seis pasos: el brief, el plan con su primer cambio, el estilo en tres pantallas junto a la competencia que estudió, probar el prototipo aprobado, construir a partir de él, y un lanzamiento que espera a una persona.">
</picture>

Este repositorio es el constructor de apps completo: el estudio, la CLI `ape`, la consola de administración y los paquetes. Tu agente empieza desde las piezas que toda app necesita, no desde una carpeta vacía.

## Lo que apruebas es lo que se publica

- **Investigado:** tu agente estudia las apps que tus clientes usan hoy y te muestra tu estilo junto a ellas.
- **Funcional:** el prototipo es la app misma, funcionando con datos de ejemplo, con el modelo de datos que guardará.
- **Fiel:** la construcción publica exactamente las pantallas que aprobaste.

[Cómo funciona el prototipo →](docs/PROTOTYPE.md) (en inglés)

## Por qué BuffApe

- **Sin escribir código.** Di lo que quieres con tus palabras; tus agentes lo planean, diseñan, construyen y prueban.
- **Piloto automático, o tú al mando.** Deja que tus agentes trabajen solos hasta un cambio probado e integrado, o aprueba cada paso tú. Tú apruebas el plan, y los lanzamientos y el dinero siempre te esperan.
- **Un ciclo de desarrollo listo para empresas por debajo.** Cada cambio se planea, se prueba y se revisa antes de integrarse, con un prototipo primero para cada pantalla nueva, y luego se publica en staging y producción con comprobaciones de salud, copias de seguridad y vuelta atrás.

**La alternativa de código abierto de peso pesado a Lovable, Bolt y Replit.** Lo que [ninguno de los diez constructores de apps con IA que comparamos](https://buffape.com/compare), entre ellos Lovable, Bolt, Replit y v0, te da:

- **Apps para web, iPhone y Android con una consola de administración**, desde un solo código: personas, roles, inicio de sesión en dos pasos, un registro de auditoría, una bandeja de soporte, pagos y traducciones.
- **El constructor completo, gratis en tu propia computadora.** De código abierto bajo Apache-2.0, sin nada que alquilar.
- **Tu propio plan de IA.** Claude Code, Codex u OpenCode con la suscripción que ya pagas, no los créditos de un constructor. BuffApe nunca te pide tus datos de acceso a la IA.

## Inicio rápido

Necesitas Node 24.16 o más reciente, pnpm 9 (`npm install -g pnpm@9`), Git y Docker en marcha.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Después, `pnpm ape ui` abre el estudio. Los agentes usan `npm create --yes @buffcore@latest my-app -- --json`, que responde con una línea de JSON y los siguientes comandos.

**Estado:** versión preliminar, en la 0.8. Funciona de punta a punta, y todavía cambia entre versiones; las notas de cada versión y sus problemas conocidos están en el [registro de cambios](CHANGELOG.md).

## Qué incluye

- **Las piezas que toda app necesita.** Inicio de sesión y roles, pagos, correo, archivos, tareas en segundo plano, una consola de administración, e inglés y español.
- **Usa solo lo que necesitas.** Las funciones quedan apagadas hasta que tu plan las enciende, y lo apagado queda fuera de tu build.
- **Despliega en tu propio servidor.** `ape server setup` prepara un servidor Ubuntu limpio, y `ape deploy` publica en él.

## Sobre qué funciona

Un stack moderno de TypeScript de punta a punta, hecho para crecer desde tu primer usuario hasta tráfico real sin reescribir nada.

| Capa | Qué |
|---|---|
| **Lenguaje** | TypeScript (estricto) sobre Node.js 24 LTS, de la base de datos al teléfono |
| **API** | Fastify 5, con esquemas Zod 4 compartidos por el servidor y sus clientes, y una especificación OpenAPI generada a partir de ellos |
| **Tiempo real** | WebSockets en tantas instancias de la API como ejecutes: Redis 8 entrega cada mensaje a la instancia que tiene el socket, sin perder ni duplicar nada |
| **Datos** | PostgreSQL 18, con pgvector para embeddings y búsqueda de texto completo integrada; migraciones de MikroORM 7, de subida y de bajada |
| **Tareas en segundo plano** | Una cola en Postgres (`SKIP LOCKED`): una tarea se confirma con la escritura que la causó, y varios workers la comparten con seguridad |
| **Apps** | Expo y React Native con React 19: un solo código para iOS, Android y la web. La consola de administración es React y Vite |
| **Inicio de sesión** | Better Auth: passkeys, doble factor, Apple y Google, y OAuth 2.1 para otras apps y agentes de IA por MCP |
| **Archivos** | Cualquier almacenamiento compatible con S3 |
| **IA** | Un módulo `ai` para cada llamada a un modelo, con Anthropic, OpenAI y Google detrás; cambiar de modelo es un ajuste |
| **En producción** | Docker y Caddy, con HTTPS, en cualquier servidor Linux; comprobaciones de salud, logs estructurados, copias de seguridad y vuelta atrás incluidos |

Cada proveedor está detrás de una interfaz, así que nada te ata, y todo funciona en un servidor que es tuyo.

## Ejecútalo

| Dirección | Qué es |
|---|---|
| `http://127.0.0.1:4400` | La API, y los correos de desarrollo en `/dev/emails` |
| `http://127.0.0.1:4401` | La consola de administración. Entra como `owner@example.test` / `owner-dev-password` |
| `http://127.0.0.1:4402` | La app web. Entra como `member@example.test` / `member-dev-password` |
| `http://127.0.0.1:4410` | El estudio, con `pnpm ape ui` |

Son cuentas de ejemplo, solo para desarrollo. Para construir con un agente, inicia su sesión en tu computadora primero: `claude auth login` o `codex login`. Luego sigue la [guía de inicio](docs/GETTING_STARTED.md) o construye una primera función con el [tutorial](docs/TUTORIAL.md) (en inglés).

## Hecho con BuffApe

<a href="https://github.com/buffape/reach">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/reach-dark.webp">
    <img src=".github/readme/reach-light.webp" width="800" alt="La bandeja compartida de BuffApe Reach, desde su prototipo, con datos de ejemplo.">
  </picture>
</a>

**[BuffApe Reach](https://github.com/buffape/reach)** es correo para fundadores y equipos pequeños: una bandeja compartida, novedades para quienes se registraron, y una IA que ordena y redacta. Lo estamos construyendo con BuffApe, en abierto. Su prototipo es la misma app, con 925 escenas, cada una revisada en claro y oscuro; sus [registros de ejemplo](https://github.com/buffape/reach/tree/main/prototype/data) son el modelo de datos que sigue su construcción.

## ¿Cuál es la trampa?

No la hay. BuffApe es gratis y de código abierto bajo Apache-2.0. BuffApe Cloud, que llegará más adelante, es BuffApe gestionado por nosotros, para quien prefiera no administrar servidores. BuffApe sigue siendo gratis y abierto de todos modos.

## Lo que viene

Esto es lo próximo que construimos, en este orden. Las tres cosas llegan aquí, gratis bajo Apache-2.0.

<sub><b>EN MARCHA</b></sub>

### Construye con el agente que ya te encanta

Usa el agente que te gusta y que ya pagas, y cámbialo cuando salga uno mejor, sin mover tu código. O dale a cada tarea su propio agente: uno planifica, otro construye y un tercero revisa el trabajo.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/agents-dark.webp">
  <img src=".github/readme/agents-light.webp" width="820" alt="Veinte agentes de programación. Claude Code, Codex y OpenCode funcionan hoy; GitHub Copilot CLI, Cursor, Gemini CLI, Antigravity, Amp, Cline, Kilo Code, Goose, Kiro CLI, Qwen Code, Kimi Code, Auggie, Factory Droid, Qoder CLI, CodeBuddy Code, Grok Build y Muse Code están en camino.">
</picture>

Claude Code, Codex y OpenCode funcionan hoy. El resto llega a través del protocolo abierto Agent Client Protocol (ACP), y cada uno dice con claridad si lo hemos probado nosotros.

<sub><b>LO SIGUIENTE</b></sub>

### Tu sitio, tu blog y tu documentación, gestionados por tu agente

Páginas de aterrizaje para cada campaña, un blog y documentación, con el aspecto de tu app y guardados en su base de datos. Constrúyelo con tu agente. Luego gestiónalo con tu agente.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/content-dark.webp">
  <img src=".github/readme/content-light.webp" width="1232" alt="Riverbend Dental, un producto de ejemplo, con su propio aspecto: la página de aterrizaje de una campaña de primavera, un artículo de su blog y su documentación de ayuda.">
</picture>

- **Cada página, fiel a tu marca.** Tu agente diseña los bloques y las plantillas una vez. Cada página, artículo y documento se construye con ellos.
- **Publica sin desplegar.** Escribe, programa y publica desde tu panel de administración, con cada cambio en el historial.
- **Gestiónalo desde cualquier agente.** Pídele al tuyo que redacte un artículo, corrija un documento o lance la página de una campaña, por el MCP de tu propia app, solo con los permisos que tú le des.
- **Fácil de encontrar.** Páginas rápidas, sitemaps, tarjetas para compartir y RSS, y documentación que las herramientas de IA leen como Markdown y `llms.txt`.

<sub><b>PLANEADO</b></sub>

### Flujos de trabajo: automatiza el trabajo alrededor de tu app

Describe una tarea en una frase: seguir a la competencia, investigar clientes potenciales, probar tu registro después de cada versión. Tu agente construye el flujo, lo prueba con datos reales y te pregunta antes de activarlo.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/workflows-dark.webp">
  <img src=".github/readme/workflows-light.webp" width="1232" alt="La prueba de un flujo de trabajo con datos reales, de su prototipo con datos de ejemplo: el grafo se ilumina paso a paso, 14 elementos esperan a una persona y un paso de IA muestra su configuración, lo que produjo, cuánto tardó y cuánto costó.">
</picture>

- **Los resultados llegan a tu app,** a sus propias tablas, gráficos y pantallas, no al panel de otra herramienta.
- **Manual hasta que confíes en él.** Cualquier paso puede esperar tu sí. Cuando sus ejecuciones lo demuestren, lo dejas funcionar solo.
- **Cada ejecución a la vista:** qué leyó y produjo cada paso, cuánto tardó y cuánto costó, dentro de los límites de gasto que tú fijes.

Dale una estrella al repositorio para seguir el avance, o cuéntanos qué construirías con esto en [Discusiones](https://github.com/buffape/buffape/discussions/categories/ideas).

## Documentación

La documentación está en inglés: [el proceso](docs/PROCESS.md), [el prototipo](docs/PROTOTYPE.md), [la arquitectura](docs/ARCHITECTURE.md), [funciones y módulos](docs/FEATURES.md), [extensiones](docs/EXTENSIONS.md), [el estudio](docs/WORKBENCH.md) y [versiones y actualizaciones](docs/RELEASES_AND_UPGRADES.md). [Toda la documentación](docs/README.md) · Para agentes: [llms.txt](llms.txt)

## Contribuir

Somos un equipo pequeño con poco tiempo para revisar. Las correcciones pequeñas son bienvenidas. Para una función nueva, abre primero una [discusión](https://github.com/buffape/buffape/discussions/categories/ideas), para que nadie pierda su trabajo. Firma tus commits (`git commit -s`). [CONTRIBUTING.md](CONTRIBUTING.md) tiene la configuración y las reglas. Las preguntas van a [Discusiones](https://github.com/buffape/buffape/discussions) o a [Discord](https://discord.gg/5fwtff8hAX).

¿Quieres ayuda para empezar? [Agenda una llamada gratis](https://buffape.com/call) y lo configuramos contigo.

## Seguridad

Reporta una vulnerabilidad en privado, nunca en un issue público: consulta [SECURITY.md](SECURITY.md).

## Licencia

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Marcas y forks

La licencia cubre el código, no los nombres. "BuffApe" y el logotipo del simio son marcas de BuffApe. Haz forks con libertad, y dale a tu fork su propio nombre: [TRADEMARK.md](TRADEMARK.md).
