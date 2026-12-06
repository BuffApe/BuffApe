import type { ModuleManifest } from './module.ts';

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

/**
 * Why a module's routes can't start (CONNECT.md): every route needs a `name`, snake_case and
 * unique in its module, since its key `<module>.<name>` names it at every door (the audit row,
 * rules, `runAction`, the MCP tool `<module>_<name>`); and a write offered to machines must be an
 * action.
 */
export function routeNameProblems(module: ModuleManifest): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const { route, auditOnce } of module.routes ?? []) {
    const at = `${route.method} ${route.path}`;
    if (auditOnce && (route.audit !== 'sensitive-read' || route.action)) {
      problems.push(`${at}: auditOnce needs a sensitive-read and no action`);
    }
    const seconds = auditOnce?.seconds;
    if (seconds !== undefined && !(Number.isInteger(seconds) && seconds > 0)) {
      problems.push(`${at}: auditOnce seconds must be a whole number above 0`);
    }
    if (route.mcp && route.method !== 'GET' && !route.action) {
      problems.push(`${at} is offered to machines: a write must be an action`);
    }
    if (route.flow !== undefined) {
      const offered = module.extension?.offers?.includes(`${module.key}.${route.name}`);
      if (route.flow !== true || !offered) {
        problems.push(`${at}: flow: true requires an extension offer`);
      }
    }
    if (route.audit === 'none-for-machines' && route.action) {
      problems.push(`${at}: none-for-machines is not allowed on an action`);
    }
    if (route.audit === 'none-for-machines' && route.carries?.length) {
      problems.push(
        `${at}: none-for-machines is not allowed with sensitive kinds: ${route.carries.join(', ')}`,
      );
    }
    // A route written without the type (plain JavaScript, a cast) may still come without one.
    if ((route.name as string | undefined) === undefined) {
      problems.push(`${at} needs a name, e.g. "publish_set"`);
    } else if (!SNAKE_CASE.test(route.name)) {
      problems.push(`${at}: the name "${route.name}" must be snake_case`);
    } else if (seen.has(route.name)) {
      problems.push(`${at}: the name "${route.name}" is taken in this module`);
    } else seen.add(route.name);
  }
  return problems.map((problem) => `Module "${module.key}": ${problem}`);
}
