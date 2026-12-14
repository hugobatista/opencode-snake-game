export type Settings = {
  enabled: boolean
  opacity: number
  tickMs: number
  cellSize: number
  initialLetters: number
  letterCount: number
  spawnIntervalMs: number
  timeoutSeconds: number
  command: string
  debug: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  opacity: 0.6,
  tickMs: 80,
  cellSize: 32,
  initialLetters: 10,
  letterCount: 100,
  spawnIntervalMs: 3_000,
  timeoutSeconds: 900,
  command: "",
  debug: false,
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback
}

function numberOr(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  integer = false,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const clamped = Math.min(max, Math.max(min, value))
  return integer ? Math.round(clamped) : clamped
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback
}

/**
 * Normalize anything read from storage or an RPC envelope into a complete,
 * in-range settings object. A malformed field falls back to its default; a
 * valid field is clamped, never rejected.
 */
export function sanitizeSettings(value: unknown): Settings {
  const record =
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {}
  const letterCount = numberOr(
    record.letterCount,
    DEFAULT_SETTINGS.letterCount,
    1,
    500,
    true,
  )
  const initialLetters = numberOr(
    record.initialLetters,
    DEFAULT_SETTINGS.initialLetters,
    0,
    500,
    true,
  )
  return {
    enabled: booleanOr(record.enabled, DEFAULT_SETTINGS.enabled),
    opacity: numberOr(record.opacity, DEFAULT_SETTINGS.opacity, 0.05, 1),
    tickMs: numberOr(record.tickMs, DEFAULT_SETTINGS.tickMs, 20, 2_000, true),
    cellSize: numberOr(
      record.cellSize,
      DEFAULT_SETTINGS.cellSize,
      8,
      128,
      true,
    ),
    initialLetters: Math.min(initialLetters, letterCount),
    letterCount,
    spawnIntervalMs: numberOr(
      record.spawnIntervalMs,
      DEFAULT_SETTINGS.spawnIntervalMs,
      250,
      60_000,
      true,
    ),
    timeoutSeconds: numberOr(
      record.timeoutSeconds,
      DEFAULT_SETTINGS.timeoutSeconds,
      5,
      3_600,
      true,
    ),
    command: stringOr(record.command, DEFAULT_SETTINGS.command).trim().slice(
      0,
      2_048,
    ),
    debug: booleanOr(record.debug, DEFAULT_SETTINGS.debug),
  }
}

export function settingsFromEnvelope(value: unknown): Settings {
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    if ("settings" in record) return sanitizeSettings(record.settings)
  }
  return sanitizeSettings(value)
}

export function settingsEnvelope(settings: Settings): {
  settings: Settings
} {
  return { settings }
}

export function onOff(value: boolean): string {
  return value ? "on" : "off"
}

export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.round((seconds / 60) * 10) / 10
  return `${minutes}m`
}
