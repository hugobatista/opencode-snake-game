import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, test } from "bun:test"
import mod, { createPlugin } from "../server/index"
import { buildArgs, type GameChild, type ResolveResult, type SpawnFn } from "../server/game"
import { DEFAULT_SETTINGS, type Settings } from "../gui/lib/settings"
import type { StatusResponse } from "../gui/lib/contracts"

const stateRoot = mkdtempSync(join(tmpdir(), "snake-game-state-"))
process.env.XDG_STATE_HOME = stateRoot

type HarnessEvent = {
  type: string
  data: { sessionID: string; status?: { type: string } }
}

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

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeout = 1_000,
): Promise<void> {
  const started = Date.now()
  while (!(await predicate())) {
    if (Date.now() - started > timeout) {
      throw new Error("timed out waiting for the condition")
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

type HarnessOptions = {
  readonly stored?: unknown
  readonly resolve?: ResolveResult
}

function createHarness(options: HarnessOptions = {}) {
  const storage = new Map<string, unknown>()
  if (options.stored !== undefined) storage.set("settings", options.stored)

  const rpc: Record<string, (input: unknown) => Promise<unknown>> = {}
  const emitted: Array<{ event: string; data: unknown }> = []
  const spawns: Array<{ command: string; args: readonly string[] }> = []
  const children: FakeChild[] = []
  const queue: HarnessEvent[] = []
  const waiters: Array<(event: HarnessEvent | undefined) => void> = []
  let closed = false

  function close(): void {
    closed = true
    for (const waiter of waiters.splice(0)) waiter(undefined)
  }

  function emit(event: HarnessEvent): void {
    const waiter = waiters.shift()
    if (waiter !== undefined) waiter(event)
    else queue.push(event)
  }

  const ctx = {
    storage: {
      get: async (key: string) => storage.get(key),
      set: async (key: string, value: unknown) => {
        storage.set(key, value)
      },
      remove: async (key: string) => {
        storage.delete(key)
      },
    },
    rpc: {
      register: async (
        _contract: unknown,
        handlers: Record<string, (input: unknown) => Promise<unknown>>,
      ) => {
        Object.assign(rpc, handlers)
        return {
          events: {
            emit: async (event: string, data: unknown) => {
              emitted.push({ event, data })
            },
          },
          dispose: async () => {},
        }
      },
    },
    event: {
      subscribe: async function* (input: {
        signal?: AbortSignal
        types?: readonly string[]
      }) {
        input.signal?.addEventListener("abort", close, { once: true })
        while (!closed) {
          const event = queue.shift()
          if (event !== undefined) {
            yield event
            continue
          }
          const next = await new Promise<HarnessEvent | undefined>((resolve) =>
            waiters.push(resolve),
          )
          if (next === undefined) return
          yield next
        }
      },
    },
  }

  const plugin = createPlugin({
    resolve: () =>
      options.resolve ?? {
        ok: true,
        binary: {
          command: "/fake/game",
          argsPrefix: [],
          source: "configured",
        },
      },
    spawn: ((command, args) => {
      spawns.push({ command, args })
      const child = fakeChild()
      children.push(child)
      return child
    }) as SpawnFn,
  })

  let cleanup: (() => Promise<void>) | undefined

  return {
    storage,
    rpc,
    emitted,
    spawns,
    children,
    emit,
    async init(): Promise<void> {
      cleanup =
        ((await plugin.setup(ctx as never)) as unknown as
          | (() => Promise<void>)
          | undefined) ?? undefined
    },
    async dispose(): Promise<void> {
      close()
      await cleanup?.()
    },
    settings: () => {
      const value = storage.get("settings")
      return value === undefined ? undefined : (value as Settings)
    },
  }
}

const cleanups: Harness[] = []
type Harness = ReturnType<typeof createHarness>

async function init(options: HarnessOptions = {}): Promise<Harness> {
  const harness = createHarness(options)
  await harness.init()
  cleanups.push(harness)
  return harness
}

describe("module shape", () => {
  test("default export has an id and setup", () => {
    expect(mod.id).toBe("snake-game")
    expect(typeof mod.setup).toBe("function")
  })
})

describe("session tracking", () => {
  test("starts the game on execution.started and stops on success", async () => {
    const harness = await init()
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "s1" },
    })
    await waitFor(() => harness.spawns.length === 1)
    expect(harness.spawns[0]?.command).toBe("/fake/game")
    expect(harness.spawns[0]?.args).toEqual(buildArgs(DEFAULT_SETTINGS))

    harness.emit({
      type: "session.execution.succeeded",
      data: { sessionID: "s1" },
    })
    await waitFor(() => harness.children[0]?.killed.length === 1)
    expect(harness.children[0]?.killed).toContain("SIGTERM")
  })

  test("keeps the game while a subagent still runs", async () => {
    const harness = await init()
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "main" },
    })
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "child" },
    })
    await waitFor(() => harness.spawns.length === 1)

    harness.emit({
      type: "session.execution.succeeded",
      data: { sessionID: "main" },
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(harness.children[0]?.killed.length).toBe(0)

    harness.emit({
      type: "session.execution.failed",
      data: { sessionID: "child" },
    })
    await waitFor(() => harness.children[0]?.killed.length === 1)
  })

  test("uses session.status busy and idle as a fallback", async () => {
    const harness = await init()
    harness.emit({
      type: "session.status",
      data: { sessionID: "s1", status: { type: "busy" } },
    })
    await waitFor(() => harness.spawns.length === 1)

    harness.emit({
      type: "session.status",
      data: { sessionID: "s1", status: { type: "idle" } },
    })
    await waitFor(() => harness.children[0]?.killed.length === 1)
  })

  test("a retry status keeps the game open", async () => {
    const harness = await init()
    harness.emit({
      type: "session.status",
      data: { sessionID: "s1", status: { type: "busy" } },
    })
    await waitFor(() => harness.spawns.length === 1)
    harness.emit({
      type: "session.status",
      data: { sessionID: "s1", status: { type: "retry" } },
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(harness.children[0]?.killed.length).toBe(0)
    harness.emit({
      type: "session.status",
      data: { sessionID: "s1", status: { type: "idle" } },
    })
    await waitFor(() => harness.children[0]?.killed.length === 1)
  })

  test("session.idle stops a session-owned game", async () => {
    const harness = await init()
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "s1" },
    })
    await waitFor(() => harness.spawns.length === 1)
    harness.emit({ type: "session.idle", data: { sessionID: "s1" } })
    await waitFor(() => harness.children[0]?.killed.length === 1)
  })

  test("does not start when disabled", async () => {
    const harness = await init({
      stored: { ...DEFAULT_SETTINGS, enabled: false },
    })
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "s1" },
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(harness.spawns.length).toBe(0)
  })

  test("keeps loading when the binary is missing", async () => {
    const harness = await init({ resolve: { ok: false, reason: "not found" } })
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "s1" },
    })
    await waitFor(async () => {
      const status = (await harness.rpc.status?.({})) as StatusResponse
      return status.lastError === "not found"
    })
    const status = (await harness.rpc.status?.({})) as StatusResponse
    expect(status.running).toBe(false)
    expect(status.lastError).toBe("not found")
  })
})

describe("settings rpc", () => {
  test("returns the installed plugin version", async () => {
    const harness = await init()
    const response = (await harness.rpc.version?.({})) as { version: string }
    expect(response.version).toMatch(/^\d+\.\d+\.\d+$/)
  })

  test("returns defaults and persists a sanitized update", async () => {
    const harness = await init()
    const initial = (await harness.rpc.get?.({})) as { settings: Settings }
    expect(initial.settings).toEqual(DEFAULT_SETTINGS)

    const saved = (await harness.rpc.set?.({
      settings: { ...DEFAULT_SETTINGS, opacity: 9, command: "  game  " },
    })) as { settings: Settings }
    expect(saved.settings.opacity).toBe(1)
    expect(saved.settings.command).toBe("game")
    expect(harness.settings()?.opacity).toBe(1)
    expect(
      harness.emitted.some((entry) => entry.event === "updated"),
    ).toBe(true)
  })

  test("reset restores the defaults and clears storage", async () => {
    const harness = await init({
      stored: { ...DEFAULT_SETTINGS, opacity: 0.9 },
    })
    await harness.rpc.reset?.({})
    expect(harness.storage.has("settings")).toBe(false)
    const settings = (await harness.rpc.get?.({})) as { settings: Settings }
    expect(settings.settings.opacity).toBe(DEFAULT_SETTINGS.opacity)
  })

  test("enabling with no active session does not start the game", async () => {
    const harness = await init({
      stored: { ...DEFAULT_SETTINGS, enabled: false },
    })
    await harness.rpc.set?.({
      settings: { ...DEFAULT_SETTINGS, enabled: true },
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(harness.spawns.length).toBe(0)
  })
})

describe("manual control", () => {
  test("play starts a manual game and stop kills it", async () => {
    const harness = await init()
    const started = (await harness.rpc.play?.({})) as StatusResponse
    expect(started.running).toBe(true)
    expect(harness.spawns.length).toBe(1)

    const stopped = (await harness.rpc.stop?.({})) as StatusResponse
    expect(stopped.running).toBe(false)
    expect(harness.children[0]?.killed).toContain("SIGTERM")
  })

  test("a manual game is not stopped by session idle", async () => {
    const harness = await init()
    await harness.rpc.play?.({})
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "s1" },
    })
    harness.emit({
      type: "session.execution.succeeded",
      data: { sessionID: "s1" },
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(harness.children[0]?.killed.length).toBe(0)
  })

  test("does not start a manual game when disabled", async () => {
    const harness = await init({
      stored: { ...DEFAULT_SETTINGS, enabled: false },
    })
    const status = (await harness.rpc.play?.({})) as StatusResponse
    expect(status.running).toBe(false)
    expect(harness.spawns.length).toBe(0)
  })

  test("disabling stops a running manual game", async () => {
    const harness = await init()
    await harness.rpc.play?.({})
    expect(harness.spawns.length).toBe(1)
    await harness.rpc.set?.({
      settings: { ...DEFAULT_SETTINGS, enabled: false },
    })
    await waitFor(() => harness.children[0]?.killed.length === 1)
  })

  test("re-reads enabled from storage before starting a session", async () => {
    const harness = await init()
    harness.storage.set("settings", {
      ...DEFAULT_SETTINGS,
      enabled: false,
    })
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "s1" },
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(harness.spawns.length).toBe(0)
  })

  test("emits statusChanged when the game exits on its own", async () => {
    const harness = await init()
    await harness.rpc.play?.({})
    await waitFor(() =>
      harness.emitted.some(
        (entry) =>
          entry.event === "statusChanged" &&
          (entry.data as StatusResponse).running,
      ),
    )
    harness.children[0]?.emitExit(0)
    await waitFor(() =>
      harness.emitted.some(
        (entry) =>
          entry.event === "statusChanged" &&
          !(entry.data as StatusResponse).running,
      ),
    )
  })
})

describe("cleanup", () => {
  test("stops the game and closes the subscription", async () => {
    const harness = await init()
    harness.emit({
      type: "session.execution.started",
      data: { sessionID: "s1" },
    })
    await waitFor(() => harness.spawns.length === 1)
    await harness.dispose()
    expect(harness.children[0]?.killed).toContain("SIGTERM")
  })
})

afterAll(async () => {
  for (const harness of cleanups) await harness.dispose()
  rmSync(stateRoot, { recursive: true, force: true })
})
