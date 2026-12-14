import { describe, expect, test } from "bun:test"
import { createSettingsSync } from "../src/settings-client"
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "../src/settings"

function createClient(initial: Settings) {
  let stored = sanitizeSettings(initial)
  let event: ((payload: { data: unknown }) => void) | undefined
  const rpc = {
    get: async () => ({ settings: stored }),
    set: async (input: { settings: Settings }) => {
      stored = sanitizeSettings(input.settings)
      return { settings: stored }
    },
    reset: async () => {
      stored = sanitizeSettings(undefined)
      return { settings: stored }
    },
    events: {
      on: (
        _name: string,
        handler: (payload: { data: unknown }) => void,
      ) => {
        event = handler
        return () => {
          event = undefined
        }
      },
    },
  }
  return {
    client: { rpc: () => rpc } as never,
    rpc,
    get stored() {
      return stored
    },
    emit(settings: Settings) {
      event?.({ data: { settings } })
    },
  }
}

describe("createSettingsSync", () => {
  test("connects, loads and applies events", async () => {
    const fake = createClient({ ...DEFAULT_SETTINGS, opacity: 0.7 })
    const seen: Settings[] = []
    const sync = createSettingsSync({
      client: () => fake.client,
      set: (next) => seen.push(next),
    })

    sync.connect()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(seen.at(-1)?.opacity).toBe(0.7)

    fake.emit({ ...DEFAULT_SETTINGS, opacity: 0.9 })
    expect(seen.at(-1)?.opacity).toBe(0.9)
    sync.stop()
    fake.emit({ ...DEFAULT_SETTINGS, opacity: 0.2 })
    expect(seen.at(-1)?.opacity).toBe(0.9)
  })

  test("saves and resets through the RPC", async () => {
    const fake = createClient(DEFAULT_SETTINGS)
    const seen: Settings[] = []
    const sync = createSettingsSync({
      client: () => fake.client,
      set: (next) => seen.push(next),
    })

    await sync.save({ ...DEFAULT_SETTINGS, tickMs: 60 })
    expect(fake.stored.tickMs).toBe(60)
    expect(seen.at(-1)?.tickMs).toBe(60)

    await sync.reset()
    expect(fake.stored.tickMs).toBe(DEFAULT_SETTINGS.tickMs)
    expect(seen.at(-1)?.tickMs).toBe(DEFAULT_SETTINGS.tickMs)
  })

  test("does not apply a value while a local edit is pending", async () => {
    const fake = createClient({ ...DEFAULT_SETTINGS, opacity: 0.8 })
    const seen: Settings[] = []
    let canApply = false
    const sync = createSettingsSync({
      client: () => fake.client,
      set: (next) => seen.push(next),
      canApply: () => canApply,
    })

    sync.connect()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(seen).toEqual([])
    canApply = true
    await sync.refresh()
    expect(seen.at(-1)?.opacity).toBe(0.8)
  })

  test("reports load errors", async () => {
    const errors: string[] = []
    const sync = createSettingsSync({
      client: () =>
        ({
          rpc: () => ({
            get: async () => {
              throw new Error("offline")
            },
            events: { on: () => () => {} },
          }),
        }) as never,
      set: () => {},
      onLoadError: (message) => errors.push(message),
    })
    sync.connect()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(errors).toContain("offline")
  })
})
