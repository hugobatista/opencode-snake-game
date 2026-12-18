import { delimiter, join } from "node:path"
import { describe, expect, test } from "bun:test"
import {
  GameManager,
  buildArgs,
  findOnPath,
  resolveBinary,
  type GameChild,
  type SpawnFn,
} from "../server/game"
import { DEFAULT_SETTINGS } from "../gui/lib/settings"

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
      binary: {
        command: "/opt/game",
        argsPrefix: [],
        source: "configured",
      },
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
      binary: {
        command: join("/opt", "game"),
        argsPrefix: [],
        source: "configured",
      },
    })
  })

  test("reports a missing configured command", () => {
    const result = resolveBinary(
      { command: "/nope" },
      { executable: () => false },
    )
    expect(result.ok).toBe(false)
  })

  test("falls back to PATH", () => {
    const result = resolveBinary(
      { command: "" },
      {
        env: { PATH: "/usr/local/bin" },
        executable: (path) =>
          path === join("/usr/local/bin", "opencode-snake-game"),
      },
    )
    expect(result).toEqual({
      ok: true,
      binary: {
        command: join("/usr/local/bin", "opencode-snake-game"),
        argsPrefix: [],
        source: "path",
      },
    })
  })

  test("searches the uv tool directory", () => {
    const binary = join("/home/me", ".local", "bin", "opencode-snake-game")
    const result = resolveBinary(
      { command: "" },
      {
        env: { PATH: "/usr/bin", HOME: "/home/me" },
        executable: (path) => path === binary,
      },
    )
    expect(result).toEqual({
      ok: true,
      binary: { command: binary, argsPrefix: [], source: "path" },
    })
  })

  test("runs the bundled wheel through uv", () => {
    const wheel =
      "/pkg/dist/python/opencode_snake_game-0.1.0-py3-none-any.whl"
    const constraints = "/pkg/dist/python/constraints.txt"
    const result = resolveBinary(
      { command: "" },
      {
        env: { PATH: "" },
        executable: () => false,
        uv: "/usr/bin/uv",
        wheel,
        constraints,
      },
    )
    expect(result).toEqual({
      ok: true,
      binary: {
        command: "/usr/bin/uv",
        argsPrefix: [
          "tool",
          "run",
          "--python",
          "3.13",
          "--constraints",
          constraints,
          "--from",
          wheel,
          "opencode-snake-game",
        ],
        source: "wheel",
      },
    })
  })

  test("falls back to the PyPI package through uv", () => {
    const result = resolveBinary(
      { command: "" },
      {
        env: { PATH: "" },
        executable: () => false,
        uv: "/usr/bin/uv",
        wheel: null,
        constraints: null,
        version: "0.1.0",
      },
    )
    expect(result).toEqual({
      ok: true,
      binary: {
        command: "/usr/bin/uv",
        argsPrefix: [
          "tool",
          "run",
          "--python",
          "3.13",
          "--from",
          "opencode-snake-game==0.1.0",
          "opencode-snake-game",
        ],
        source: "pypi",
      },
    })
  })

  test("supports the uvx alias", () => {
    const result = resolveBinary(
      { command: "" },
      {
        env: { PATH: "" },
        executable: () => false,
        uv: "/usr/bin/uvx",
        wheel: null,
        constraints: null,
        version: "0.1.0",
      },
    )
    expect(result).toMatchObject({
      ok: true,
      binary: {
        command: "/usr/bin/uvx",
        argsPrefix: [
          "--python",
          "3.13",
          "--from",
          "opencode-snake-game==0.1.0",
          "opencode-snake-game",
        ],
        source: "pypi",
      },
    })
  })

  test("reports a fully missing binary", () => {
    const result = resolveBinary(
      { command: "" },
      {
        env: { PATH: "/usr/bin" },
        executable: () => false,
        uv: null,
        wheel: null,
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
          binary: {
            command: "/fake/game",
            argsPrefix: [],
            source: "configured",
          },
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

  test("passes the resolver prefix arguments", () => {
    const spawns: Array<{ command: string; args: readonly string[] }> = []
    const game = new GameManager({
      spawn: (command, args) => {
        spawns.push({ command, args })
        return fakeChild()
      },
      resolve: () => ({
        ok: true,
        binary: {
          command: "/usr/bin/uv",
          argsPrefix: [
            "tool",
            "run",
            "--python",
            "3.13",
            "--from",
            "/pkg/game.whl",
            "opencode-snake-game",
          ],
          source: "wheel",
        },
      }),
      log: () => {},
    })
    expect(game.start(DEFAULT_SETTINGS, "session")).toBe(true)
    expect(spawns[0]?.command).toBe("/usr/bin/uv")
    expect(spawns[0]?.args.slice(0, 7)).toEqual([
      "tool",
      "run",
      "--python",
      "3.13",
      "--from",
      "/pkg/game.whl",
      "opencode-snake-game",
    ])
    expect(spawns[0]?.args).toContain("--opacity")
  })

  test("computes the running duration", () => {
    let now = 1_000
    const game = new GameManager({
      spawn: () => fakeChild(),
      resolve: () => ({
        ok: true,
        binary: {
          command: "/fake/game",
          argsPrefix: [],
          source: "configured",
        },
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
