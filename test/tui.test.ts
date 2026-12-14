import { describe, expect, test } from "bun:test"
import tui from "../src/tui"
import { DEFAULT_SETTINGS, type Settings } from "../src/settings"
import type { StatusResponse } from "../src/rpc"

type Layer = {
  mode?: string
  commands?: Array<{
    id?: string
    slash?: { name: string; aliases?: string[] }
    run?: () => Promise<void>
  }>
}

const STATUS: StatusResponse = {
  version: "0.1.0",
  running: false,
  command: "/fake/game",
  source: "bundled",
  lastError: "",
  debugPath: "/tmp/debug.log",
  debugBytes: 12,
}

function createContext(choices: string[], initial: Settings = DEFAULT_SETTINGS) {
  const layers: Array<() => Layer> = []
  const alerts: Array<{ title?: string; message?: string }> = []
  const toasts: Array<{ message: string; variant?: string }> = []
  const sets: unknown[] = []
  const resets: unknown[] = []
  const plays: unknown[] = []
  const stops: unknown[] = []

  const client = {
    get: async () => ({ settings: initial }),
    status: async () => STATUS,
    set: async (input: unknown) => {
      sets.push(input)
      return { settings: initial }
    },
    reset: async () => {
      resets.push({})
      return { settings: initial }
    },
    play: async () => {
      plays.push({})
      return { ...STATUS, running: true }
    },
    stop: async () => {
      stops.push({})
      return STATUS
    },
    clearDebug: async () => STATUS,
  }

  const ctx = {
    client: { rpc: () => client },
    keymap: {
      layer: (factory: () => Layer) => {
        layers.push(factory)
      },
    },
    ui: {
      dialog: {
        select: async () => choices.shift(),
        prompt: async () => undefined,
        alert: async (input: { title?: string; message?: string }) => {
          alerts.push(input)
        },
        confirm: async () => false,
      },
      toast: {
        show: (input: { message: string; variant?: string }) => {
          toasts.push(input)
        },
      },
    },
  }

  return {
    ctx,
    layers,
    alerts,
    toasts,
    sets,
    resets,
    plays,
    stops,
  }
}

function commandOf(layers: Array<() => Layer>) {
  const layer = layers[0]?.()
  const command = layer?.commands?.find(
    (entry) => entry.id === "snake-game.settings",
  )
  if (command === undefined) throw new Error("settings command missing")
  return command
}

describe("module shape", () => {
  test("default export has an id and setup", () => {
    expect(tui.id).toBe("snake-game")
    expect(typeof tui.setup).toBe("function")
  })
})

describe("settings command", () => {
  test("registers a global palette and slash command", () => {
    const harness = createContext([])
    tui.setup(harness.ctx as never)
    const layer = harness.layers[0]?.()
    expect(layer?.mode).toBe("global")
    const command = commandOf(harness.layers)
    expect(command.slash?.name).toBe("snake-game")
    expect(command.slash?.aliases).toEqual(["snake"])
  })

  test("status shows the running state and binary", async () => {
    const harness = createContext(["status", "done"])
    tui.setup(harness.ctx as never)
    await commandOf(harness.layers).run?.()
    const alert = harness.alerts[0]
    expect(alert?.message).toContain("Running: off")
    expect(alert?.message).toContain("Binary: /fake/game (bundled)")
    expect(alert?.message).toContain("Plugin version: 0.1.0")
  })

  test("play starts a manual game and reports success", async () => {
    const harness = createContext(["play", "done"])
    tui.setup(harness.ctx as never)
    await commandOf(harness.layers).run?.()
    expect(harness.plays.length).toBe(1)
    expect(harness.toasts[0]?.message).toBe("Snake game started")
    expect(harness.toasts[0]?.variant).toBe("success")
  })

  test("the disabled editor enables the plugin", async () => {
    const harness = createContext(["enabled", "done"], {
      ...DEFAULT_SETTINGS,
      enabled: false,
    })
    tui.setup(harness.ctx as never)
    await commandOf(harness.layers).run?.()
    expect(harness.sets.length).toBe(1)
    const saved = (harness.sets[0] as { settings: Settings }).settings
    expect(saved.enabled).toBe(true)
  })
})
