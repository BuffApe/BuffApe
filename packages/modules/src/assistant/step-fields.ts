import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import type { Ctx, FoundRoute } from '@buffcore/server';

export function stepFields(
  ctx: Ctx,
  found: FoundRoute | undefined,
): NonNullable<AssistantPlanStep['fields']> {
  const schema = found?.route.body?.toJSONSchema({ io: 'input', unrepresentable: 'any' });
  return Object.entries(schema?.properties ?? {})
    .filter(([key]) => key !== 'recipients')
    .map(([key, schema]) => {
      const field = typeof schema === 'object' ? schema : {};
      const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');
      const label = field.description ?? words.charAt(0).toUpperCase() + words.slice(1);
      const kind =
        field.type === 'string' || field.type === 'number' || field.type === 'boolean'
          ? field.type
          : 'json';
      return {
        key,
        label: ctx.t(label, { defaultValue: label }),
        kind,
        long: kind === 'json' || /^(message|body|text)$/i.test(key) || (field.maxLength ?? 0) > 200,
      };
    });
}
