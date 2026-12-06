<div align="center">

<img src=".github/readme/icon.png" width="88" height="88" alt="BuffApe">

# BuffApe

**Crea un producto real con tus agentes de IA: web, iOS y Android, y el panel de administración para llevarlo todo, del plan a producción.**

[Sitio web](https://buffape.com) · [Inicio rápido](#inicio-rápido) · [Documentación](docs/README.md) · [Ejemplo: Reach](https://github.com/buffape/reach) · [Discusiones](https://github.com/buffape/buffape/discussions) · [English](README.md)

[![npm](https://img.shields.io/npm/v/@buffcore/cli?label=npm&color=f5c542)](https://www.npmjs.com/package/@buffcore/cli) [![CI](https://github.com/buffape/buffape/actions/workflows/ci.yml/badge.svg)](https://github.com/buffape/buffape/actions/workflows/ci.yml) [![Licencia](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

</div>

## Inicio rápido

Necesitas Node 24.16 o más reciente, pnpm 9 (`npm install -g pnpm@9`), Git y Docker en marcha.

```sh
npm create @buffcore@latest my-app
cd my-app
pnpm bootstrap
pnpm dev
```

Después, `pnpm ape ui` abre el estudio. Los agentes usan `npm create --yes @buffcore@latest my-app -- --json`, que responde con una línea de JSON y los siguientes comandos.

**Estado:** versión preliminar, en la 0.8. Funciona de punta a punta, y todavía cambia entre versiones ([registro de cambios](CHANGELOG.md)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.gif">
  <img src=".github/readme/hero-light.gif" width="1280" alt="El estudio construyendo una pequeña app de tutorías en seis pasos: el brief, el plan con su primer cambio, elegir un estilo, probar y aprobar el prototipo, construir a partir de él, y un lanzamiento que espera a una persona.">
</picture>

BuffApe es un framework y un estudio para crear un producto con agentes de programación con IA. Este repositorio es el constructor de apps completo: los paquetes, la CLI `ape`, el estudio, la consola de administración y las plantillas. Funciona con Claude Code, Codex y OpenCode, con tu sesión iniciada en tu propia computadora y con tu propio plan. Le da a tu producto las piezas que toda app necesita, y un proceso que mantiene honestos a los agentes. Tu agente podría construir todo esto desde una carpeta vacía. Con BuffApe, no empieza desde cero.

## Qué incluye

- **Tus agentes, tus suscripciones.** Claude Code, Codex u OpenCode trabajan en tu computadora. BuffApe nunca pide sus credenciales.
- **Planear, prototipar, construir.** Cada cambio empieza como un plan, tiene un prototipo navegable que tú apruebas, y luego se construye. Las pantallas que aprobaste son las que se publican.
- **Un solo código para web, iOS y Android.** Expo y React Native, con una consola de administración en la web.
- **Las piezas que toda app necesita.** Inicio de sesión y roles, pagos, correo, archivos, tareas en segundo plano, una consola de administración, e inglés y español.
- **Usa solo lo que necesitas.** Las funciones quedan apagadas hasta que tu plan las enciende, y lo apagado queda fuera de tu build.
- **Comprobaciones automáticas en cada cambio.** `ape change --check` corre las pruebas y comprobaciones de un cambio. Cada pantalla del prototipo se captura en claro y oscuro, y se revisa en busca de texto cortado, zonas táctiles pequeñas y poco contraste.
- **Despliega en tu propio servidor.** `ape server setup` prepara un servidor Ubuntu limpio, y `ape deploy` publica en él.
- **Apache-2.0.** Libre para usar, cambiar y vender.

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

**[BuffApe Reach](https://github.com/buffape/reach)** es correo para fundadores y equipos pequeños: una bandeja compartida, novedades para quienes se registraron, y una IA que ordena y redacta. Lo estamos construyendo con BuffApe, en abierto.

## ¿Cuál es la trampa?

No la hay. BuffApe es libre y de código abierto bajo Apache-2.0. BuffApe Cloud, que llegará más adelante, es BuffApe gestionado por nosotros, para quien prefiera no administrar servidores. BuffApe sigue libre y abierto de todos modos.

## Documentación

La documentación está en inglés: [el proceso](docs/PROCESS.md), [la arquitectura](docs/ARCHITECTURE.md), [funciones y módulos](docs/FEATURES.md), [extensiones](docs/EXTENSIONS.md), [el estudio](docs/WORKBENCH.md) y [versiones y actualizaciones](docs/RELEASES_AND_UPGRADES.md). [Toda la documentación](docs/README.md) · Para agentes: [llms.txt](llms.txt)

## Estado

Versión preliminar, en la 0.8. Funciona de punta a punta hoy, y todavía cambia entre versiones; las notas de cada versión están en el [registro de cambios](CHANGELOG.md), con sus problemas conocidos.

## Contribuir

Somos un equipo pequeño con poco tiempo para revisar. Las correcciones pequeñas son bienvenidas. Para una función nueva, abre primero una [discusión](https://github.com/buffape/buffape/discussions/categories/ideas), para que nadie pierda su trabajo. Firma tus commits (`git commit -s`). [CONTRIBUTING.md](CONTRIBUTING.md) tiene la configuración y las reglas. Las preguntas van a [Discusiones](https://github.com/buffape/buffape/discussions) o a [Discord](https://discord.gg/5fwtff8hAX).

¿Quieres ayuda para empezar? [Agenda una llamada gratis](https://buffape.com/call) y lo configuramos contigo.

## Seguridad

Reporta una vulnerabilidad en privado, nunca en un issue público: consulta [SECURITY.md](SECURITY.md).

## Licencia

[Apache-2.0](LICENSE). © 2026 BuffApe.

## Marcas y forks

La licencia cubre el código, no los nombres. "BuffApe" y el logotipo del simio son marcas de BuffApe. Haz forks con libertad, y dale a tu fork su propio nombre: [TRADEMARK.md](TRADEMARK.md).
