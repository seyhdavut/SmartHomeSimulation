import { AuditLogEntry } from './types';

const SECRET_KEYS = /token|password|secret|apikey|api_key|authorization|cookie|credential/i;

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (/(AIza[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z]{10,}|Bearer\s+[A-Za-z0-9._-]+)/i.test(value)) {
      return '[REDACTED]';
    }
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export class AssistantAuditLogger {
  private entries: AuditLogEntry[] = [];
  private readonly maxEntries: number;

  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
  }

  public record(entry: AuditLogEntry): AuditLogEntry {
    const sanitized: AuditLogEntry = {
      ...entry,
      validatedParams: (redactSensitiveData(entry.validatedParams) as Record<string, unknown>) || {},
      error: entry.error ? String(redactSensitiveData(entry.error)) : undefined,
      rollbackInfo: entry.rollbackInfo ? String(redactSensitiveData(entry.rollbackInfo)) : undefined,
    };
    this.entries = [sanitized, ...this.entries].slice(0, this.maxEntries);
    return sanitized;
  }

  public updateEntry(actionId: string, patch: Partial<AuditLogEntry>): void {
    this.entries = this.entries.map((e) => (e.actionId === actionId ? { ...e, ...patch } : e));
  }

  public getEntries(): AuditLogEntry[] {
    return [...this.entries];
  }

  public clear(): void {
    this.entries = [];
  }
}
