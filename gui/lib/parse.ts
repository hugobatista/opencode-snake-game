import type {
  CheckStatus,
  DebugInfo,
  Diagnostics,
  StatusResponse,
} from "./contracts"

type RecordValue = Record<string, unknown>

function asRecord(value: unknown): RecordValue | undefined {
  return value !== null && typeof value === "object"
    ? (value as RecordValue)
    : undefined
}

function stringField(record: RecordValue, key: string): string {
  const value = record[key]
  return typeof value === "string" ? value : ""
}

export function parseStatus(value: unknown): StatusResponse | undefined {
  const record = asRecord(value)
  if (record === undefined || typeof record.running !== "boolean") {
    return undefined
  }
  return {
    version: stringField(record, "version"),
    running: record.running,
    command: stringField(record, "command"),
    source: stringField(record, "source"),
    lastError: stringField(record, "lastError"),
    debugPath: stringField(record, "debugPath"),
    debugBytes:
      typeof record.debugBytes === "number" ? record.debugBytes : 0,
  }
}

export function parseVersion(value: unknown): string | undefined {
  const record = asRecord(value)
  return record !== undefined && typeof record.version === "string"
    ? record.version
    : undefined
}

export function parseDebugInfo(value: unknown): DebugInfo | undefined {
  const record = asRecord(value)
  if (
    record === undefined ||
    typeof record.path !== "string" ||
    typeof record.bytes !== "number"
  ) {
    return undefined
  }
  return { path: record.path, bytes: record.bytes }
}

export function parseDiagnostics(value: unknown): Diagnostics | undefined {
  const record = asRecord(value)
  if (record === undefined || !Array.isArray(record.checks)) return undefined
  const checks: Diagnostics["checks"] = []
  for (const item of record.checks) {
    const check = asRecord(item)
    if (
      check === undefined ||
      typeof check.id !== "string" ||
      typeof check.label !== "string" ||
      (check.status !== "ok" &&
        check.status !== "warn" &&
        check.status !== "fail") ||
      typeof check.details !== "string"
    ) {
      return undefined
    }
    checks.push({
      id: check.id,
      label: check.label,
      status: check.status,
      details: check.details,
    })
  }
  return { ok: record.ok === true, checks }
}

export function diagnosticGlyph(status: CheckStatus): string {
  return status === "ok" ? "✓" : status === "warn" ? "!" : "✗"
}

export function diagnosticColor(
  status: CheckStatus,
): "status-success" | "status-warning" | "status-danger" {
  return status === "ok"
    ? "status-success"
    : status === "warn"
      ? "status-warning"
      : "status-danger"
}
