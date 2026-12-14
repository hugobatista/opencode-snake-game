import { delimiter, dirname, join } from "node:path"
import { describe, expect, test } from "bun:test"
import {
  GameManager,
  buildArgs,
  findOnPath,
  platformPackage,
  resolveBinary,
  type GameChild,
  type SpawnFn,
} from "../src/game"
import { DEFAULT_SETTINGS } from "../src/settings"

type FakeChild = GameChild & {
  killed: Array<NodeJS.Signals | undefined>
  emitExit: (code?: number | null) => void
  emitError: (error: Error) => void
}

function fakeChild(): FakeChild {
  const listeners: {
    error: Array<(error: Error) => void>
    exit: Array<(code: number | null, signal: NodeJS.Signals | null) => void>
  } = { error: [], exit: [] }
  return {
    killed: [],
    kill(signal) {
      this.killed.push(signal)
      return true
    },
    on(event: "error" | "exit", listener: (...args: never[]) => void) {
      if (event === "error") {
        listeners.error.push(listener as (error: Error) => void)
      } else {
        listeners.exit.push(
          listener as (
            code: number | null,
            signal: NodeJS.Signals | null,
          ) => void,
        )
      }
    },
    emitExit(code = 0) {
      for (const listener of listeners.exit) listener(code, null)
    },
    emitError(error) {
      for (const listener of listeners.error) listener(error)
    },
  }
}

describe("buildArgs", () => {
  test("passes every setting to the Python CLI", () => {
    expect(buildArgs({ ...DEFAULT_SETTINGS, opacity: 0.9, tickMs: 60 })).toEqual(
      [
        "--opacity",
        "0.9",
        "--tick-ms",
        "60",
        "--cell-size",
        "32",
        "--initial-letters",
        "10",
        "--letter-count",
        "100",
        "--spawn-interval-ms",
        "3000",
        "--max-lifetime-ms",
        "900000",
      ],
    )
  })
})

describe("platformPackage", () => {
  test("maps supported platforms", () => {
    expect(platformPackage("linux", "x64")).toBe(
      "opencode-snake-game-linux-x64",
    )
    expect(platformPackage("darwin", "arm64")).toBe(
      "opencode-snake-game-darwin-arm64",
    )
    expect(platformPackage("darwin", "x64")).toBe(
      "opencode-snake-game-darwin-x64",
    )
  })

  test("returns undefined for unsupported platforms", () => {
    expect(platformPackage("win32", "x64")).toBeUndefined()
    expect(platformPackage("linux", "arm64")).toBeUndefined()
  })
})

describe("findOnPath", () => {
  test("returns the first executable match", () => {
    const env = { PATH: ["/one", "/two"].join(delimiter) }
    const found = findOnPath(
      "opencode-snake-game",
      env,
      (candidate) => candidate === join("/two", "opencode-snake-game"),
    )
    expect(found).toBe(join("/two", "opencode-snake-game"))
  })

  test("returns undefined when nothing matches", () => {
    expect(
      findOnPath("opencode-snake-game", { PATH: "/one" }, () => false),
    ).toBeUndefined()
  })
})

describe("resolveBinary", () => {
  test("prefers a configured executable", () => {
    const result = resolveBinary(
      { command: "/opt/game" },
      { executable: (path) => path === "/opt/game" },
    )
    expect(result).toEqual({
      ok: true,
      binary: { command: "/opt/game", source: "configured" },
    })
  })

  test("resolves a configured bare name through PATH", () => {
    const result = resolveBinary(
      { command: "game" },
      {
        env: { PATH: "/opt" },
        executable: (path) => path === join("/opt", "game"),
      },
    )
    expect(result).toEqual({
      ok: true,
      binary: { command: join("/opt", "game"), source: "configured" },
    })
  })

  test("reports a missing configured command", () => {
    const result = resolveBinary(
      { command: "/nope" },
      { executable: () => false },
    )
    expect(result.ok).toBe(false)
  })

  test("resolves the bundled platform package", () => {
    const manifest = "/pkg/node_modules/opencode-snake-game-linux-x64/package.json"
    const binary = join(dirname(manifest), "bin", "opencode-snake-game")
    const result = resolveBinary(
      { command: "" },
      {
        platform: "linux",
        arch: "x64",
        resolvePackage: (name) =>
          name === "opencode-snake-game-linux-x64" ? manifest : undefined,
        executable: (path) => path === binary,
      },
    )
    expect(result).toEqual({
      ok: true,
      binary: { command: binary, source: "bundled" },
    })
  })

  test("falls back to PATH", () => {
    const result = resolveBinary(
      { command: "" },
      {
        platform: "win32",
        arch: "x64",
        env: { PATH: "/usr/local/bin" },
        executable: (path) =>
          path === join("/usr/local/bin", "opencode-snake-game"),
      },
    )
    expect(result).toEqual({
      ok: true,
      binary: {
        command: join("/usr/local/bin", "opencode-snake-game"),
        source: "path",
      },
    })
  })

  test("reports a fully missing binary", () => {
    const result = resolveBinary(
      { command: "" },
      {
        platform: "win32",
        arch: "x64",
        env: { PATH: "/usr/bin" },
        executable: () => false,
      },
    )
    expect(result.ok).toBe(false)
  })
})

describe("GameManager", () => {
  function manager(spawns: Array<{ command: string; args: readonly string[] }>) {
    const child = fakeChild()
    const changes: number[] = []
    const spawn: SpawnFn = (command, args) => {
      spawns.push({ command, args })
      return child
    }
    return {
      child,
      changes,
      manager: new GameManager({
        spawn,
        resolve: () => ({
          ok: true,
          binary: { command: "/fake/game", source: "configured" },
        }),
        log: () => {},
        onChange: () => changes.push(1),
        now: () => 1_000,
      }),
    }
  }

  test("starts once and stops with SIGTERM", () => {
    const spawns: Array<{ command: string; args: readonly string[] }> = []
    const { manager: game, child } = manager(spawns)
    expect(game.running).toBe(false)
    expect(game.start(DEFAULT_SETTINGS, "session")).toBe(true)
    expect(game.running).toBe(true)
    expect(game.currentReason).toBe("session")
    expect(spawns.length).toBe(1)
    expect(spawns[0]?.command).toBe("/fake/game")
    expect(game.start(DEFAULT_SETTINGS, "session")).toBe(true)
    expect(spawns.length).toBe(1)
    game.stop()
    expect(game.running).toBe(false)
    expect(child.killed).toContain("SIGTERM")
  })

  test("clears state when the process exits", () => {
    const { manager: game, child } = manager([])
    game.start(DEFAULT_SETTINGS, "manual")
    expect(game.currentReason).toBe("manual")
    child.emitExit(0)
    expect(game.running).toBe(false)
    expect(game.currentReason).toBeNull()
    expect(game.lastError).toBeNull()
  })

  test("records spawn errors", () => {
    const { manager: game, child } = manager([])
    game.start(DEFAULT_SETTINGS, "session")
    child.emitError(new Error("boom"))
    expect(game.running).toBe(false)
    expect(game.lastError).toBe("boom")
  })

  test("reports a missing binary without spawning", () => {
    const spawns: Array<{ command: string; args: readonly string[] }> = []
    const game = new GameManager({
      spawn: (command, args) => {
        spawns.push({ command, args })
        return fakeChild()
      },
      resolve: () => ({ ok: false, reason: "not found" }),
      log: () => {},
    })
    expect(game.start(DEFAULT_SETTINGS, "session")).toBe(false)
    expect(spawns.length).toBe(0)
    expect(game.lastError).toBe("not found")
  })

  test("computes the running duration", () => {
    let now = 1_000
    const game = new GameManager({
      spawn: () => fakeChild(),
      resolve: () => ({
        ok: true,
        binary: { command: "/fake/game", source: "configured" },
      }),
      log: () => {},
      now: () => now,
    })
    expect(game.runningForMs).toBe(0)
    game.start(DEFAULT_SETTINGS, "session")
    now = 4_000
    expect(game.runningForMs).toBe(3_000)
  })
})
