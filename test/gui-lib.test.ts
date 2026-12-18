import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { controlContract, debugContract } from "../gui/lib/contracts"
import { formatBytes } from "../gui/lib/format"
import {
  diagnosticColor,
  diagnosticGlyph,
  parseDebugInfo,
  parseDiagnostics,
  parseStatus,
  parseVersion,
} from "../gui/lib/parse"
import {
  rpcErrorMessage,
  rpcOutput,
  unwrapEventPayload,
  unwrapRpcOutput,
} from "../gui/lib/rpc"
import {
  DEFAULT_SETTINGS,
  SETTINGS_LIMITS,
  sanitizeSettings,
  settingsEqual,
} from "../gui/lib/settings"

const guiLib = join(import.meta.dir, "..", "gui", "lib")

describe("pure GUI library", () => {
  test("only has relative imports and no host globals", () => {
    const files = readdirSync(guiLib).filter((name) => name.endsWith(".ts"))
    expect(files.length).toBeGreaterThan(0)
    for (const file of files) {
      const text = readFileSync(join(guiLib, file), "utf8")
      for (const match of text.matchAll(
        /\bfrom\s+["']([^"']+)["']|\bimport\s+["']([^"']+)["']/g,
      )) {
        const specifier = match[1] ?? match[2] ?? ""
        expect(specifier.startsWith(".")).toBe(true)
      }
      expect(text).not.toMatch(
        /\b(?:process\.env|Bun\.|document\.|window\.|require\s*\()/,
      )
    }
  })

  test("entry assigns the plugin half to module.exports", () => {
    const entry = readFileSync(join(guiLib, "..", "init.tsx"), "utf8")
    expect(entry).toMatch(/module\.exports\s*=\s*plugin\.defineWindow\s*\(/)
    expect(entry).not.toMatch(/^\s*export\s+(?:default|\{|const|let|var|function|class)\b/m)
  })

  test("contracts carry the version method and stable ids", () => {
    expect(controlContract.id).toBe("snake-game.control")
    expect(debugContract.id).toBe("snake-game.debug")
    expect("version" in controlContract.methods).toBe(true)
    expect(Object.keys(debugContract.methods).sort()).toEqual([
      "clear",
      "info",
      "write",
    ])
  })

  test("settings limits and equality follow sanitizeSettings", () => {
    expect(SETTINGS_LIMITS.opacity.max).toBe(1)
    expect(sanitizeSettings({ opacity: 9 }).opacity).toBe(1)
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS })).toBe(true)
    expect(settingsEqual(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, debug: true })).toBe(
      false,
    )
  })

  test("formatBytes matches the Debug section sizes", () => {
    expect(formatBytes(-1)).toBe("0 B")
    expect(formatBytes(512)).toBe("512 B")
    expect(formatBytes(1536)).toBe("1.5 KB")
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB")
  })

  test("parses RPC payloads defensively", () => {
    expect(parseVersion({ version: "0.2.0" })).toBe("0.2.0")
    expect(parseVersion({})).toBeUndefined()
    expect(
      parseStatus({
        version: "0.2.0",
        running: true,
        command: "/game",
        source: "configured",
        lastError: "",
        debugPath: "/tmp/debug.log",
        debugBytes: 12,
      }),
    ).toMatchObject({ running: true, command: "/game", debugBytes: 12 })
    expect(parseStatus({ running: "yes" })).toBeUndefined()
    expect(parseDebugInfo({ path: "/tmp/debug.log", bytes: 3 })).toEqual({
      path: "/tmp/debug.log",
      bytes: 3,
    })
    expect(parseDebugInfo({ path: 2 })).toBeUndefined()
    expect(
      parseDiagnostics({
        ok: true,
        checks: [
          { id: "display", label: "Display", status: "warn", details: "Wayland" },
        ],
      }),
    ).toEqual({
      ok: true,
      checks: [
        { id: "display", label: "Display", status: "warn", details: "Wayland" },
      ],
    })
    expect(parseDiagnostics({ ok: true, checks: [{ status: "other" }] })).toBeUndefined()
    expect(diagnosticGlyph("ok")).toBe("✓")
    expect(diagnosticGlyph("warn")).toBe("!")
    expect(diagnosticGlyph("fail")).toBe("✗")
    expect(diagnosticColor("ok")).toBe("status-success")
    expect(diagnosticColor("warn")).toBe("status-warning")
    expect(diagnosticColor("fail")).toBe("status-danger")
  })

  test("unwraps RPC outputs and events defensively", () => {
    const settings = { settings: DEFAULT_SETTINGS }
    expect(unwrapRpcOutput({ output: settings })).toEqual(settings)
    expect(unwrapRpcOutput({ data: { output: settings } })).toEqual(settings)
    expect(unwrapRpcOutput({ data: settings })).toEqual(settings)
    expect(unwrapRpcOutput(settings)).toEqual(settings)
    expect(rpcOutput({ ok: true, status: 200, json: { output: settings } })).toEqual(
      settings,
    )
    expect(() => rpcOutput({ ok: false, status: 500, error: "boom" })).toThrow(
      "boom",
    )
    expect(rpcErrorMessage({ ok: false, status: 404 })).toBe("HTTP 404")
    expect(
      rpcErrorMessage({
        ok: false,
        status: 400,
        json: { _tag: "RpcError", message: "rpc unavailable" },
        text: '{"_tag":"RpcError","message":"rpc unavailable"}',
      }),
    ).toBe("rpc unavailable")
    expect(unwrapEventPayload({ data: { output: settings } })).toEqual(settings)
    expect(unwrapEventPayload({ data: settings })).toEqual(settings)
    expect(unwrapEventPayload(settings)).toEqual(settings)
  })
})
