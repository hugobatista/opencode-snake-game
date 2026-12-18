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

export const SETTINGS_LIMITS = {
  opacity: { min: 0.05, max: 1, integer: false },
  tickMs: { min: 20, max: 2_000, integer: true },
  cellSize: { min: 8, max: 128, integer: true },
  initialLetters: { min: 0, max: 500, integer: true },
  letterCount: { min: 1, max: 500, integer: true },
  spawnIntervalMs: { min: 250, max: 60_000, integer: true },
  timeoutSeconds: { min: 5, max: 3_600, integer: true },
} as const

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
    SETTINGS_LIMITS.letterCount.min,
    SETTINGS_LIMITS.letterCount.max,
    true,
  )
  const initialLetters = numberOr(
    record.initialLetters,
    DEFAULT_SETTINGS.initialLetters,
    SETTINGS_LIMITS.initialLetters.min,
    SETTINGS_LIMITS.initialLetters.max,
    true,
  )
  return {
    enabled: booleanOr(record.enabled, DEFAULT_SETTINGS.enabled),
    opacity: numberOr(
      record.opacity,
      DEFAULT_SETTINGS.opacity,
      SETTINGS_LIMITS.opacity.min,
      SETTINGS_LIMITS.opacity.max,
    ),
    tickMs: numberOr(
      record.tickMs,
      DEFAULT_SETTINGS.tickMs,
      SETTINGS_LIMITS.tickMs.min,
      SETTINGS_LIMITS.tickMs.max,
      true,
    ),
    cellSize: numberOr(
      record.cellSize,
      DEFAULT_SETTINGS.cellSize,
      SETTINGS_LIMITS.cellSize.min,
      SETTINGS_LIMITS.cellSize.max,
      true,
    ),
    initialLetters: Math.min(initialLetters, letterCount),
    letterCount,
    spawnIntervalMs: numberOr(
      record.spawnIntervalMs,
      DEFAULT_SETTINGS.spawnIntervalMs,
      SETTINGS_LIMITS.spawnIntervalMs.min,
      SETTINGS_LIMITS.spawnIntervalMs.max,
      true,
    ),
    timeoutSeconds: numberOr(
      record.timeoutSeconds,
      DEFAULT_SETTINGS.timeoutSeconds,
      SETTINGS_LIMITS.timeoutSeconds.min,
      SETTINGS_LIMITS.timeoutSeconds.max,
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

export function settingsEqual(left: Settings, right: Settings): boolean {
  return (
    left.enabled === right.enabled &&
    left.opacity === right.opacity &&
    left.tickMs === right.tickMs &&
    left.cellSize === right.cellSize &&
    left.initialLetters === right.initialLetters &&
    left.letterCount === right.letterCount &&
    left.spawnIntervalMs === right.spawnIntervalMs &&
    left.timeoutSeconds === right.timeoutSeconds &&
    left.command === right.command &&
    left.debug === right.debug
  )
}

export function onOff(value: boolean): string {
  return value ? "on" : "off"
}

export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.round((seconds / 60) * 10) / 10
  return `${minutes}m`
}
