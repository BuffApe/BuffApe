import { type AgentChoice, type AgentsFile, WORK, type Work } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { Argument, type Command, Option } from 'commander';
import { findRoot } from '../project.ts';
import { agentName } from './agent-names.ts';
import { agentFor, committedOverrides, readAgentsFile } from './agents-file.ts';
import { mainAgentsFile } from './agents-main-file.ts';
import { findAgents } from './ui/chat/find.ts';
import { scrubLaunchIds } from './ui/chat/launch-ids.ts';
import { en } from './who.en.ts';
import { agentsDiffer } from './who-difference.ts';

const messages = createI18n({
  catalogs: [
    {
      en,
      es: {
        'who.help': 'Quién hace cada tipo de trabajo y los agentes de este equipo',
        'who.json': 'Mostrar JSON para herramientas',
        'who.tool':
          '`ape who [work] --json`: asignaciones de plan/agents.md, reemplazos por el agente predeterminado, avisos de validación y agentes disponibles en este equipo. Incluye el modelo y el esfuerzo de cada trabajo. No lee archivos de inicio de sesión.',
        'who.work': 'El tipo de trabajo (o loop)',
        'who.invalid':
          'No se pudo leer plan/agents.md. Revisa la cabecera y los nombres de los agentes.',
        'who.missing': 'No hay plan/agents.md; se usa el valor de la plantilla (claude, guide).',
        'who.agentsDiffer':
          'plan/agents.md tiene cambios que main no tiene; solo cuenta el archivo guardado en main',
        'who.choice': '{work}: {agent}',
        'who.model': 'modelo: {model}',
        'who.effort': 'esfuerzo: {effort}',
        'who.default': 'el valor predeterminado del agente',
        'who.auto': 'Auto',
        'who.takeover': '{agent} reemplazó a {asked}.',
        'who.warning': 'Aviso: la validación usa el mismo agente que la programación.',
        'who.found': '{agent}: {state}',
        'who.ready': 'listo',
        'who.setup': 'necesita configuración; consulta Agentes',
        'who.signin': 'inicia sesión o revisa la CLI',
        'who.missingAgent': 'sin instalar',
        'who.soon': 'aún no compatible; revisa la versión admitida',
        'who.work.planning': 'planificación',
        'who.work.design': 'diseño',
        'who.work.coding': 'programación',
        'who.work.tests': 'pruebas',
        'who.work.validation': 'validación',
        'who.work.fixes': 'correcciones',
        'who.work.loop': 'proceso',
      },
    },
  ],
});

const t = (key: string, values?: Record<string, unknown>) =>
  messages.t(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0] as string,
    key,
    values,
  );

/** No file means the template defaults; the response makes that absence explicit. */
export async function whoResult(
  work?: Work | 'loop',
  root = findRoot(),
  detect = () => findAgents(undefined, root),
) {
  const file = await readAgentsFile(root);
  const settings: AgentsFile = file ?? { default: 'claude', work: {}, level: 'guide' };
  const found = await detect();
  const committed = await mainAgentsFile(root);
  const saved = await committedOverrides(root, settings, committed);
  const choices = Object.fromEntries(
    (work ? [work] : WORK).map((kind) => [kind, agentFor(kind, saved, found)]),
  );
  const difference = (await agentsDiffer(root, committed))
    ? {
        agentsDiffer: true,
        notice: t('who.agentsDiffer'),
        model_effort_from: 'main',
        work_level_from: 'working',
      }
    : {};
  const result = {
    ok: true,
    configured: file !== null,
    settings: saved,
    choices,
    found,
    ...difference,
  };
  return JSON.parse(scrubLaunchIds(JSON.stringify(result))) as typeof result;
}

export async function who(
  work: Work | 'loop' | undefined,
  options: { json?: boolean },
): Promise<void> {
  try {
    const result = await whoResult(work);
    if (options.json) console.log(JSON.stringify(result));
    else printWords(result);
    process.exitCode = 0;
  } catch {
    const error = t('who.invalid');
    if (options.json) console.log(JSON.stringify({ ok: false, error }));
    else console.error(error);
    process.exitCode = 2;
  }
}

function printWords(result: Awaited<ReturnType<typeof whoResult>>): void {
  if (!result.configured) console.log(t('who.missing'));
  if (result.notice) console.log(result.notice);
  for (const [work, choice] of Object.entries(result.choices) as [string, AgentChoice][]) {
    console.log(
      [
        t('who.choice', { work: t(`who.work.${work}`), agent: choice.agent }),
        ...(['model', 'effort'] as const).map((field) =>
          t(`who.${field}`, {
            [field]:
              choice[field] !== 'auto'
                ? choice[field]
                : t(
                    work !== 'loop' && result.settings[field]?.[work as Work] === 'auto'
                      ? 'who.auto'
                      : 'who.default',
                  ),
          }),
        ),
      ]
        .filter(Boolean)
        .join(' '),
    );
    if (choice.notice) console.log(choice.notice);
    if (choice.tookOver)
      console.log(
        t('who.takeover', { agent: agentName(choice.agent), asked: agentName(choice.asked ?? '') }),
      );
    if (choice.sameAsCoder) console.log(t('who.warning'));
  }
  for (const found of result.found) {
    const key = found.state === 'missing' ? 'missingAgent' : found.state;
    console.log(t('who.found', { agent: found.id, state: t(`who.${key}`) }));
  }
}

export function addWhoCommand(program: Command): void {
  program
    .command('who')
    .description(t('who.help'))
    .addOption(new Option('--json', t('who.json')))
    .addArgument(new Argument('[work]', t('who.work')).choices([...WORK, 'loop']))
    .action(who);
}

/** The MCP door uses the same command and catalog. */
export function whoToolDescription(): string {
  return t('who.tool');
}
