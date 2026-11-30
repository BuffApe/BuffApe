// What Operations › Status shows (v0.6, version P2): the shapes its view takes. The container
// (`StatusScreen`, S20) maps them from the status route's answer (`OpsStatus`, S7 and S8) with
// `status-map.ts`, showing only what the server answers. Every state is honest: a process never
// heard from is Unknown, one whose heartbeat expired is Down, and Unknown is never green.
import type { BackupFailure, BackupKind } from '@buffcore/contracts/ops';
import type { ServiceStatus } from '../../components/Badge.tsx';

export type { ServiceStatus };

/** A process (the API, the worker, the product's own): its heartbeat, every 15 s, kept for 45 s. */
export interface ProcessCheck {
  key: string;
  /** Its name, in the reader's language ("API", "Worker", the product's "Speech service"). */
  name: string;
  /** `unknown`: never heard from; `down`: its heartbeat expired; `healthy`: heard within 45 s. */
  status: ServiceStatus;
  /** The last heartbeat; null when never heard from. */
  lastSeenAt: string | null;
}

/** The database or Redis: answering when the page asked, or not. */
export interface StoreCheck {
  key: 'database' | 'redis';
  status: ServiceStatus;
}

/**
 * An outside service judged by its own traffic in the last 15 minutes: an AI provider from its
 * calls, email and push from the delivery log. No traffic is Unknown; 20% failed is Degraded; all
 * failed is Down. A channel with no service on is `off`.
 */
export interface TrafficCheck {
  key: string;
  /** Its name: the provider's ("Anthropic"), or the channel's services ("Resend"). */
  name: string;
  kind: 'ai' | 'email' | 'push';
  status: ServiceStatus | 'off';
  total: number;
  failed: number;
  /** A channel's newest service test, which decides its state while nothing was sent. */
  lastTest?: { at: string; ok: boolean } | null;
}

/** The last backup or restore test (`ape backup`, `ape backup test`). */
export interface BackupCheck {
  kind: BackupKind;
  /** `unknown`: none ran; `down`: the last failed; `degraded`: the last worked but is late. */
  status: ServiceStatus;
  /** When the last one ended; null when none ran. */
  lastRunAt: string | null;
  /** When the last one that worked ended; null when none has. */
  lastOkAt: string | null;
  /** Why the last one failed; null when it worked. */
  reason: BackupFailure | null;
}

/**
 * A line a module or an extension adds (its check in `contributes`, run on read): the same states
 * as the built-in lines. A check that fails or runs out of time is Unknown, never healthy.
 */
export interface ModuleLine {
  key: string;
  /** Its name, in the reader's language ("Queue"). */
  name: string;
  status: ServiceStatus | 'off';
  /** The one number that matters with its unit, in the reader's language ("42 waiting"). */
  value?: string;
  /** When the check last heard from what it watches; null when never. */
  lastSeenAt?: string | null;
  /** Opens the module's screen that explains the line; none: no link. */
  onOpen?: () => void;
}

/** A module's lines, under its name ("Imports"). */
export interface ModuleGroup {
  key: string;
  name: string;
  lines: readonly ModuleLine[];
}

export interface StatusViewData {
  /** When these checks ran. */
  checkedAt: string;
  processes: readonly ProcessCheck[];
  stores: readonly StoreCheck[];
  traffic: readonly TrafficCheck[];
  /** The last backup and the last restore test, in that order. */
  backups: readonly BackupCheck[];
  /** The lines modules and extensions add, by module; the view puts the worst first. */
  modules?: readonly ModuleGroup[];
}
