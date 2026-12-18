import { describe, expect, test } from "bun:test"
import {
  DEFAULT_SETTINGS,
  formatSeconds,
  onOff,
  sanitizeSettings,
  settingsEnvelope,
  settingsFromEnvelope,
} from "../gui/lib/settings"

describe("sanitizeSettings", () => {
  test("uses defaults for an empty value", () => {
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(sanitizeSettings("nope")).toEqual(DEFAULT_SETTINGS)
  })

  test("keeps valid values", () => {
    const value = {
      ...DEFAULT_SETTINGS,
      enabled: false,
      opacity: 0.9,
      tickMs: 120,
      cellSize: 24,
      initialLetters: 4,
      letterCount: 40,
      spawnIntervalMs: 1_500,
      timeoutSeconds: 60,
      command: "/opt/game",
      debug: true,
    }
    expect(sanitizeSettings(value)).toEqual(value)
  })

  test("clamps out-of-range numbers", () => {
    const value = sanitizeSettings({
      opacity: 7,
      tickMs: -1,
      cellSize: 0,
      initialLetters: 900,
      letterCount: 2,
      spawnIntervalMs: 1,
      timeoutSeconds: 99_999,
    })
    expect(value.opacity).toBe(1)
    expect(value.tickMs).toBe(20)
    expect(value.cellSize).toBe(8)
    expect(value.letterCount).toBe(2)
    expect(value.initialLetters).toBe(2)
    expect(value.spawnIntervalMs).toBe(250)
    expect(value.timeoutSeconds).toBe(3_600)
  })

  test("ignores wrong types field by field", () => {
    const value = sanitizeSettings({
      enabled: "yes",
      opacity: "0.9",
      tickMs: 120,
      debug: 1,
    })
    expect(value.enabled).toBe(true)
    expect(value.opacity).toBe(DEFAULT_SETTINGS.opacity)
    expect(value.tickMs).toBe(120)
    expect(value.debug).toBe(false)
  })

  test("trims and caps the command", () => {
    const value = sanitizeSettings({ command: `  ${"a".repeat(3_000)}  ` })
    expect(value.command.length).toBe(2_048)
    expect(value.command.startsWith(" ")).toBe(false)
  })

  test("rounds integer fields", () => {
    const value = sanitizeSettings({ tickMs: 80.6, cellSize: 32.2 })
    expect(value.tickMs).toBe(81)
    expect(value.cellSize).toBe(32)
  })
})

describe("envelopes", () => {
  test("wraps and unwraps settings", () => {
    const envelope = settingsEnvelope({ ...DEFAULT_SETTINGS, opacity: 0.5 })
    expect(settingsFromEnvelope(envelope).opacity).toBe(0.5)
  })

  test("accepts a bare settings object", () => {
    expect(settingsFromEnvelope({ opacity: 0.5 }).opacity).toBe(0.5)
  })
})

describe("display helpers", () => {
  test("onOff", () => {
    expect(onOff(true)).toBe("on")
    expect(onOff(false)).toBe("off")
  })

  test("formatSeconds", () => {
    expect(formatSeconds(30)).toBe("30s")
    expect(formatSeconds(90)).toBe("1.5m")
    expect(formatSeconds(900)).toBe("15m")
  })
})
