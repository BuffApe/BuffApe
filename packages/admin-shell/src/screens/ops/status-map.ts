// The status route's answer (`OpsStatus`) as Status shows it: states as the server decided them
// (Unknown stays Unknown), and names in the reader's language. A process, a provider or a service
// is named from the catalogs (`admin.ops.status.process.<name>`, `admin.ops.status.provider.<key>`,
// `admin.services.names.<key>`; a product adds its own there), else as the server names it. A
// module's lines come named by the server, in the reader's language; a line's screen opens with `open`.
import type { OpsStatus } from '@buffcore/contracts/ops';
import type { T } from '@buffcore/i18n';
import type { StatusViewData, TrafficCheck } from './status-types.ts';

/** A catalog's word for a key, or the key as it is. */
const named = (t: T, prefix: string) => (key: string) => {
  const label = t(`${prefix}.${key}`);
  return label === `${prefix}.${key}` ? key : label;
};

export function statusView(
  status: OpsStatus,
  t: T,
  list: (items: readonly string[]) => string,
  open?: (screen: string) => void,
): StatusViewData {
  const process = named(t, 'admin.ops.status.process');
  const provider = named(t, 'admin.ops.status.provider');
  const service = named(t, 'admin.services.names');
  const ai: TrafficCheck[] = status.ai.map((p) => ({
    key: `ai:${p.provider}`,
    name: provider(p.provider),
    kind: 'ai',
    status: p.state,
    total: p.calls,
    failed: p.failed,
  }));
  const channels: TrafficCheck[] = status.channels.map((c) => ({
    key: c.channel,
    // One row per channel, named by its services; with none on, by the channel.
    name: c.services.length
      ? list(c.services.map(service))
      : t(`admin.ops.status.kind.${c.channel}`),
    kind: c.channel,
    status: c.state,
    total: c.messages,
    failed: c.failed,
    lastTest: c.lastTest,
  }));
  return {
    checkedAt: status.checkedAt,
    processes: status.processes.map((p) => ({
      key: p.name,
      name: process(p.name),
      status: p.state,
      lastSeenAt: p.lastSeenAt,
    })),
    stores: status.stores.map((s) => ({ key: s.key, status: s.state })),
    traffic: [...ai, ...channels],
    backups: status.backups.map((b) => ({
      kind: b.kind,
      status: b.state,
      lastRunAt: b.lastRunAt,
      lastOkAt: b.lastOkAt,
      reason: b.reason,
    })),
    modules: status.modules.map((m) => ({
      key: m.key,
      name: m.name,
      lines: m.lines.map(({ state, screen, ...line }) => ({
        ...line,
        status: state,
        ...(screen && open ? { onOpen: () => open(screen) } : {}),
      })),
    })),
  };
}
