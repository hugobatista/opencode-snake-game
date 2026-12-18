import { describe, expect, test } from "bun:test"
import tui from "../tui/index"
import { DEFAULT_SETTINGS, type Settings } from "../gui/lib/settings"
import type { StatusResponse } from "../gui/lib/contracts"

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
  source: "path",
  lastError: "",
  debugPath: "/tmp/debug.log",
  debugBytes: 12,
}

function createContext(choices: string[], initial: Settings = DEFAULT_SETTINGS) {
  const layers: Array<() => Layer> = []
  const alerts: Array<{ title?: string; message?: string }> = []
  const toasts: Array<{ message: string; variant?: string }> = []
  const selects: Array<{
    title?: string
    options?: Array<{
      title?: string
      value?: string
      category?: string
      disabled?: boolean
    }>
  }> = []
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
    diagnose: async () => ({
      ok: true,
      checks: [
        { id: "python", label: "Python", status: "ok", details: "Python 3.13.11" },
        { id: "game", label: "Game executable", status: "ok", details: "/fake/game (path)" },
      ],
    }),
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
        select: async (input: {
          title?: string
          options?: Array<{
            title?: string
            value?: string
            category?: string
            disabled?: boolean
          }>
        }) => {
          selects.push(input)
          return choices.shift()
        },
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
    selects,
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
    expect(alert?.message).toContain("Executable: /fake/game (path)")
    expect(alert?.message).toContain("Plugin version: 0.1.0")
  })

  test("diagnostics lists every check", async () => {
    const harness = createContext(["diagnostics", "done"])
    tui.setup(harness.ctx as never)
    await commandOf(harness.layers).run?.()
    const alert = harness.alerts[0]
    expect(alert?.message).toContain("Python: Python 3.13.11")
    expect(alert?.message).toContain("Game executable: /fake/game (path)")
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

  test("the disabled menu only offers Enabled, Version and Done", async () => {
    const harness = createContext(["done"], {
      ...DEFAULT_SETTINGS,
      enabled: false,
    })
    tui.setup(harness.ctx as never)
    await commandOf(harness.layers).run?.()
    const options = harness.selects[0]?.options ?? []
    expect(options.map((option) => option.title)).toEqual([
      "Enabled",
      "Version",
      "Done",
    ])
    expect(options[1]?.disabled).toBe(true)
  })

  test("About is the last functional section and shows the version", async () => {
    const harness = createContext(["done"], DEFAULT_SETTINGS)
    tui.setup(harness.ctx as never)
    await commandOf(harness.layers).run?.()
    const options = harness.selects[0]?.options ?? []
    const version = options.find((option) => option.title === "Version")
    expect(version?.disabled).toBe(true)
    expect(version?.category).toBe("About")
    expect(options.at(-2)?.category).toBe("About")
  })
})
