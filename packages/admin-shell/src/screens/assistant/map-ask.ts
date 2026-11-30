import type { AssistantAsk, AssistantPurpose } from '@buffcore/contracts/automation';
import { ProductDescription } from '@buffcore/contracts/connect';
import type { T } from '@buffcore/i18n';
import { mapPlan } from './map-plan.ts';
import type { AssistantData } from './types.ts';

/** Only verified discovery reads contribute channels. Generated text contributes no identities. */
function discovery(
  ask: AssistantAsk | undefined,
  t: T,
): Pick<AssistantData, 'channels' | 'people' | 'found'> {
  const reads = ask?.answer?.reads ?? [];
  const inventory = reads
    .filter((r) => r.actionKey === 'connect.describe_product' && r.state === 'done')
    .map((r) => ProductDescription.safeParse(r.discovery))
    .find((r) => r.success);
  if (!inventory?.success) return { channels: [], people: [] };
  // list_reachable gives IDs and consent, not a person's name: never invent or display an ID as a name.
  const consents = new Map<string, Set<string>>();
  for (const read of reads) {
    if (read.actionKey !== 'connect.list_reachable' || read.state !== 'done') continue;
    const userId = read.input.params?.userId;
    const result = read.discovery as { channels?: unknown } | undefined;
    if (typeof userId !== 'string' || !Array.isArray(result?.channels)) continue;
    const agreed = consents.get(userId) ?? new Set<string>();
    for (const key of result.channels) if (typeof key === 'string') agreed.add(key);
    consents.set(userId, agreed);
  }
  return {
    ...(consents.size ? { found: consents.size } : {}),
    people: [],
    channels: inventory.data.channels.map((channel) => ({
      key: channel.key,
      label: t(`admin.assistant.channel.${channel.key}`, {
        defaultValue: t('admin.assistant.otherChannel'),
      }),
      canSend: true,
      reachable: consents.size,
      agreed: [...consents.values()].filter((keys) => keys.has(channel.key)).length,
    })),
  };
}

export function mapAsk(
  purpose: AssistantPurpose,
  ask: AssistantAsk | undefined,
  t: T,
): AssistantData {
  return {
    stage: ask?.plan?.stage ?? ask?.state ?? 'empty',
    purpose: {
      key: purpose.key,
      sees: purpose.receives.length
        ? purpose.receives
            .map((kind) =>
              t(`admin.assistant.kind.${kind}`, { defaultValue: t('admin.assistant.otherData') }),
            )
            .join(', ')
        : t('admin.assistant.ordinary'),
      keepsOut: t('admin.assistant.otherKinds'),
    },
    examples: [],
    ...(ask ? { question: ask.question } : {}),
    reads: (ask?.answer?.reads ?? []).map((read, i) => ({
      id: String(i),
      action: t('admin.assistant.readLabel', { action: read.actionKey }),
      actionKey: read.actionKey,
      state: read.state,
      ...(read.reason ? { found: t('admin.assistant.readRefused') } : {}),
    })),
    ...discovery(ask, t),
    ...(ask?.answer ? { answer: ask.answer.text } : {}),
    audit: [],
    ...(ask?.plan ? mapPlan(ask.plan, t) : {}),
  };
}
