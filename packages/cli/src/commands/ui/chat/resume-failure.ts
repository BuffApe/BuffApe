import { type ChatAdapter, jsonLine, object } from './prompt.ts';

const marker = 'no deferred tool marker found in the resumed session';
const explanation =
  '. Either the session was not deferred, the marker is stale (tool already ran), or it exceeds the tail-scan window. Provide a prompt to continue the conversation.';

// Match the whole Claude diagnostic, including its optional prefix and known explanation.
const claudeFailures = new Set([marker, `${marker}.`, `${marker}${explanation.toLowerCase()}`]);

function missingMarker(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    claudeFailures.has(
      value
        .trim()
        .toLowerCase()
        .replace(/^error: /, ''),
    )
  );
}

function otherDiagnostic(value: unknown): boolean {
  return value !== undefined && value !== '' && !missingMarker(value);
}

function markerEvent(event: Record<string, unknown>): boolean {
  if (event.code !== undefined || otherDiagnostic(event.message)) return false;
  if (event.type === 'error') {
    const error = object(event.error);
    const detail = typeof error.message === 'string' ? error.message : event.error;
    return (
      error.code === undefined &&
      error.type === undefined &&
      event.subtype === undefined &&
      !otherDiagnostic(detail) &&
      (missingMarker(event.message) || missingMarker(detail))
    );
  }
  if (event.type !== 'result' || event.is_error !== true || event.error !== undefined) return false;
  if (event.subtype !== undefined && event.subtype !== 'error_during_execution') return false;
  const { errors = [], permission_denials = [] } = event;
  return (
    Array.isArray(errors) &&
    Array.isArray(permission_denials) &&
    permission_denials.length === 0 &&
    !otherDiagnostic(event.result) &&
    errors.every(missingMarker) &&
    (errors.length > 0 || missingMarker(event.result))
  );
}

/** Per-launch facts only; no diagnostic text is retained here. */
export class ResumeFailure {
  private markerError = false;
  private eligible: boolean;

  constructor(adapter: ChatAdapter, resumed: boolean) {
    this.eligible = adapter.id === 'claude' && resumed;
  }

  block(): void {
    this.eligible = false;
  }

  line(text: string, beforeStderr: boolean): void {
    if (!this.eligible) return;
    const event = jsonLine(text);
    // Claude's system/init envelope is the only allowed output before the marker.
    if (beforeStderr && !this.markerError && event.type === 'system' && event.subtype === 'init')
      return;
    if (!this.markerError && markerEvent(event)) this.markerError = true;
    else this.block();
  }

  canRetry(stderr: string): boolean {
    return this.eligible && (missingMarker(stderr) || (!stderr.trim() && this.markerError));
  }
}
