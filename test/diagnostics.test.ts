import { describe, expect, test } from "bun:test"
import { runDiagnostics, type ExecResult } from "../src/diagnostics"
import { DEFAULT_SETTINGS } from "../src/settings"
import type { ResolveResult } from "../src/game"

const GAME: ResolveResult = {
  ok: true,
  binary: { command: "/usr/bin/opencode-snake-game", source: "path" },
}

function execOk(command: string): ExecResult {
  if (command === "/usr/bin/python3") {
    return { code: 0, stdout: "Python 3.13.11\n", stderr: "" }
  }
  if (command === "/usr/bin/uv") {
    return { code: 0, stdout: "uv 0.13.13\n", stderr: "" }
  }
  return { code: 0, stdout: "opencode-snake-game 0.1.0\n", stderr: "" }
}

function baseDeps() {
  return {
    platform: "linux" as const,
    env: { DISPLAY: ":0" },
    resolve: () => GAME,
    findPython: () => "/usr/bin/python3",
    findUv: () => "/usr/bin/uv",
    exec: async (command: string) => execOk(command),
    version: "0.1.0",
  }
}

describe("runDiagnostics", () => {
  test("reports a healthy setup", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, baseDeps())
    expect(result.ok).toBe(true)
    const ids = result.checks.map((check) => check.id)
    expect(ids).toEqual([
      "platform",
      "display",
      "python",
      "game",
      "game-version",
      "plugin",
      "debug",
    ])
    expect(result.checks.every((check) => check.status === "ok")).toBe(true)
  })

  test("fails when Python and uv are missing", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, {
      ...baseDeps(),
      findPython: () => undefined,
      findUv: () => undefined,
    })
    expect(result.ok).toBe(false)
    expect(result.checks.find((check) => check.id === "python")?.status).toBe(
      "fail",
    )
  })

  test("accepts a uv-managed Python", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, {
      ...baseDeps(),
      findPython: () => undefined,
    })
    expect(result.ok).toBe(true)
    expect(result.checks.find((check) => check.id === "python")).toMatchObject({
      status: "ok",
      details: "uv 0.13.13 (/usr/bin/uv); Python is managed by uv",
    })
  })

  test("fails when the game executable is missing", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, {
      ...baseDeps(),
      resolve: () => ({ ok: false, reason: "not installed" }),
    })
    expect(result.ok).toBe(false)
    expect(result.checks.find((check) => check.id === "game")?.details).toBe(
      "not installed",
    )
    expect(
      result.checks.some((check) => check.id === "game-version"),
    ).toBe(false)
  })

  test("fails when the game does not answer --version", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, {
      ...baseDeps(),
      exec: async (command: string) =>
        command === "/usr/bin/opencode-snake-game"
          ? { code: 1, stdout: "", stderr: "boom" }
          : execOk(command),
    })
    expect(result.ok).toBe(false)
    expect(
      result.checks.find((check) => check.id === "game-version")?.status,
    ).toBe("fail")
  })

  test("warns on Wayland without X11 but keeps the setup usable", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, {
      ...baseDeps(),
      env: { WAYLAND_DISPLAY: "wayland-0" },
    })
    expect(result.ok).toBe(true)
    expect(result.checks.find((check) => check.id === "display")).toMatchObject({
      status: "warn",
    })
  })

  test("fails without a display on Linux", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, {
      ...baseDeps(),
      env: {},
    })
    expect(result.ok).toBe(false)
    expect(result.checks.find((check) => check.id === "display")?.status).toBe(
      "fail",
    )
  })

  test("fails on an unsupported platform", async () => {
    const result = await runDiagnostics(DEFAULT_SETTINGS, {
      ...baseDeps(),
      platform: "win32",
      env: {},
    })
    expect(result.ok).toBe(false)
    expect(result.checks.find((check) => check.id === "platform")?.status).toBe(
      "fail",
    )
  })
})
