import { describe, expect, test } from "bun:test"
import { createSettingsSync, type SettingsScheduler } from "../gui/lib/settings-sync"
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "../gui/lib/settings"

type Subscription = (payload: unknown) => void

function createScheduler() {
  let nextId = 1
  let timers = new Map<number, () => void>()
  const scheduler: SettingsScheduler = {
    delay(_milliseconds, callback) {
      const id = nextId++
      timers.set(id, callback)
      return () => {
        timers.delete(id)
      }
    },
  }
  return {
    scheduler,
    pending: () => timers.size,
    runAll() {
      const due = [...timers.values()]
      timers = new Map()
      for (const callback of due) callback()
    },
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function createTransport(initial: Settings) {
  let stored = sanitizeSettings(initial)
  let subscriber: Subscription | undefined
  let failLoad = false
  let failSave = false
  let loads = 0
  let resets = 0
  const saves: Settings[] = []
  let pendingSave:
    | { value: Settings; result: ReturnType<typeof deferred<unknown>> }
    | undefined

  const transport = {
    async load() {
      loads += 1
      if (failLoad) throw new Error("offline load")
      return { settings: stored }
    },
    async save(next: Settings) {
      saves.push(next)
      if (failSave) throw new Error("offline save")
      if (pendingSave !== undefined) {
        return pendingSave.result.promise
      }
      stored = sanitizeSettings(next)
      return { settings: stored }
    },
    async reset() {
      resets += 1
      stored = sanitizeSettings(undefined)
      return { settings: stored }
    },
    subscribe(handler: Subscription) {
      subscriber = handler
      return () => {
        subscriber = undefined
      }
    },
  }

  return {
    transport,
    get stored() {
      return stored
    },
    set stored(next: Settings) {
      stored = sanitizeSettings(next)
    },
    get subscriber() {
      return subscriber
    },
    get loads() {
      return loads
    },
    get resets() {
      return resets
    },
    saves,
    set failLoad(value: boolean) {
      failLoad = value
    },
    set failSave(value: boolean) {
      failSave = value
    },
    deferSaves() {
      const result = deferred<unknown>()
      pendingSave = { value: stored, result }
      return result
    },
  }
}

function emit(transport: ReturnType<typeof createTransport>, settings: Settings) {
  transport.subscriber?.({ settings })
}

function setup(initial: Settings = DEFAULT_SETTINGS) {
  const fake = createTransport(initial)
  const scheduler = createScheduler()
  const seen: Array<{ settings: Settings; source: string }> = []
  const loadErrors: string[] = []
  const saveErrors: string[] = []
  let current = sanitizeSettings(undefined)
  const sync = createSettingsSync({
    transport: fake.transport,
    scheduler: scheduler.scheduler,
    get: () => current,
    set(next, source) {
      current = next
      seen.push({ settings: next, source })
    },
    onLoadError: (message) => loadErrors.push(message),
    onSaveError: (message) => saveErrors.push(message),
  })
  return { fake, scheduler, seen, loadErrors, saveErrors, sync, current: () => current }
}

describe("createSettingsSync", () => {
  test("loads, applies remote events and stops cleanly", async () => {
    const h = setup({ ...DEFAULT_SETTINGS, opacity: 0.7 })
    h.sync.start()
    await flush()
    expect(h.current().opacity).toBe(0.7)
    expect(h.fake.subscriber).toBeDefined()

    emit(h.fake, { ...DEFAULT_SETTINGS, opacity: 0.9 })
    expect(h.current().opacity).toBe(0.9)

    h.sync.stop()
    emit(h.fake, { ...DEFAULT_SETTINGS, opacity: 0.2 })
    expect(h.current().opacity).toBe(0.9)
    expect(h.fake.subscriber).toBeUndefined()
  })

  test("debounces local edits, serializes saves and ignores own echo", async () => {
    const h = setup()
    h.sync.start()
    await flush()
    h.seen.length = 0

    h.sync.update({ ...h.current(), opacity: 0.8 })
    h.sync.update({ ...h.current(), opacity: 0.85 })
    expect(h.scheduler.pending()).toBe(1)
    expect(h.seen.at(-1)?.source).toBe("local")
    expect(h.seen.at(-1)?.settings.opacity).toBe(0.85)

    h.scheduler.runAll()
    await flush()
    expect(h.fake.saves.length).toBe(1)
    expect(h.fake.saves[0]?.opacity).toBe(0.85)
    expect(h.fake.stored.opacity).toBe(0.85)

    const notifications = h.seen.length
    emit(h.fake, { ...DEFAULT_SETTINGS, opacity: 0.85 })
    expect(h.seen.length).toBe(notifications)
  })

  test("skips events while a save is pending and refreshes after drain", async () => {
    const h = setup()
    h.sync.start()
    await flush()
    const loadsBefore = h.fake.loads

    const result = h.fake.deferSaves()
    h.sync.update({ ...h.current(), opacity: 0.8 })
    h.scheduler.runAll()
    await flush()
    expect(h.fake.saves.length).toBe(1)

    emit(h.fake, { ...DEFAULT_SETTINGS, opacity: 0.2 })
    expect(h.current().opacity).toBe(0.8)

    h.fake.stored = { ...DEFAULT_SETTINGS, opacity: 0.8 }
    result.resolve({ settings: { ...DEFAULT_SETTINGS, opacity: 0.8 } })
    await flush()
    await flush()
    expect(h.fake.loads).toBeGreaterThan(loadsBefore)
    expect(h.current().opacity).toBe(0.8)
  })

  test("reports save errors and reloads the server values", async () => {
    const h = setup({ ...DEFAULT_SETTINGS, opacity: 0.4 })
    h.sync.start()
    await flush()
    h.fake.failSave = true

    h.sync.update({ ...h.current(), opacity: 0.8 })
    h.scheduler.runAll()
    await flush()
    await flush()
    expect(h.saveErrors).toContain("offline save")
    expect(h.current().opacity).toBe(0.4)
  })

  test("keeps a newer local edit when an earlier save fails", async () => {
    const h = setup({ ...DEFAULT_SETTINGS, opacity: 0.4 })
    h.sync.start()
    await flush()
    const loadsBefore = h.fake.loads

    h.fake.failSave = true
    h.sync.update({ ...h.current(), opacity: 0.8 })
    h.scheduler.runAll()
    h.sync.update({ ...h.current(), opacity: 0.9 })
    await flush()
    await flush()
    expect(h.saveErrors).toContain("offline save")
    expect(h.current().opacity).toBe(0.9)
    expect(h.fake.loads).toBe(loadsBefore)

    h.fake.failSave = false
    h.scheduler.runAll()
    await flush()
    await flush()
    expect(h.fake.stored.opacity).toBe(0.9)
    expect(h.current().opacity).toBe(0.9)
  })

  test("ignores a stale refresh that resolves after a newer local save", async () => {
    const scheduler = createScheduler()
    let stored = sanitizeSettings({ ...DEFAULT_SETTINGS, opacity: 0.4 })
    let loads = 0
    let resolveReload: ((value: unknown) => void) | undefined
    const seen: Settings[] = []
    let current = sanitizeSettings(undefined)
    const sync = createSettingsSync({
      transport: {
        load() {
          loads += 1
          if (loads === 1) return Promise.resolve({ settings: stored })
          return new Promise((resolve) => {
            resolveReload = resolve
          })
        },
        async save(next) {
          stored = sanitizeSettings(next)
          return { settings: stored }
        },
        async reset() {
          stored = sanitizeSettings(undefined)
          return { settings: stored }
        },
        subscribe() {
          return () => {}
        },
      },
      scheduler: scheduler.scheduler,
      get: () => current,
      set(next) {
        current = next
        seen.push(next)
      },
    })

    sync.start()
    await flush()
    expect(current.opacity).toBe(0.4)

    const staleRefresh = sync.refresh()
    sync.update({ ...current, opacity: 0.9 })
    scheduler.runAll()
    await flush()
    expect(stored.opacity).toBe(0.9)

    resolveReload?.({ settings: { ...DEFAULT_SETTINGS, opacity: 0.4 } })
    await staleRefresh
    expect(current.opacity).toBe(0.9)
    expect(seen.at(-1)?.opacity).toBe(0.9)
  })

  test("switching servers cancels a pending local save and loads the new server", async () => {
    const h = setup()
    h.sync.start()
    await flush()

    h.sync.update({ ...h.current(), opacity: 0.8 })
    expect(h.scheduler.pending()).toBe(1)
    h.fake.stored = { ...DEFAULT_SETTINGS, opacity: 0.3 }
    h.sync.switchServer()
    expect(h.current()).toEqual(DEFAULT_SETTINGS)
    await flush()
    expect(h.scheduler.pending()).toBe(0)
    expect(h.fake.saves.length).toBe(0)
    expect(h.current().opacity).toBe(0.3)
  })

  test("switching servers discards an in-flight save from the old server", async () => {
    const h = setup()
    h.sync.start()
    await flush()
    const loadsBefore = h.fake.loads

    const result = h.fake.deferSaves()
    h.sync.update({ ...h.current(), opacity: 0.8 })
    h.scheduler.runAll()
    await flush()
    expect(h.fake.saves.length).toBe(1)

    h.fake.stored = { ...DEFAULT_SETTINGS, opacity: 0.2 }
    h.sync.switchServer()
    await flush()
    expect(h.current().opacity).toBe(0.2)

    result.resolve({ settings: { ...DEFAULT_SETTINGS, opacity: 0.8 } })
    await flush()
    await flush()
    expect(h.current().opacity).toBe(0.2)
    expect(h.fake.saves.length).toBe(1)
    expect(h.fake.loads).toBeGreaterThan(loadsBefore)
  })

  test("resets optimistically through the transport", async () => {
    const h = setup({ ...DEFAULT_SETTINGS, opacity: 0.9 })
    h.sync.start()
    await flush()

    await h.sync.reset()
    expect(h.fake.resets).toBe(1)
    expect(h.current()).toEqual(DEFAULT_SETTINGS)
    expect(h.seen.some((entry) => entry.source === "reset")).toBe(true)
  })

  test("reports load errors and recovers on explicit refresh", async () => {
    const h = setup({ ...DEFAULT_SETTINGS, opacity: 0.65 })
    h.fake.failLoad = true
    h.sync.start()
    await flush()
    expect(h.loadErrors).toContain("offline load")

    h.fake.failLoad = false
    await h.sync.refresh(true)
    expect(h.current().opacity).toBe(0.65)
  })

  test("ignores stale loads after a reconnect", async () => {
    let releaseFirst: ((value: unknown) => void) | undefined
    let loads = 0
    let subscriber: Subscription | undefined
    const seen: Settings[] = []
    const sync = createSettingsSync({
      transport: {
        load() {
          loads += 1
          if (loads === 1) {
            return new Promise((resolve) => {
              releaseFirst = resolve
            })
          }
          return Promise.resolve({
            settings: { ...DEFAULT_SETTINGS, opacity: 0.8 },
          })
        },
        async save(next) {
          return { settings: next }
        },
        async reset() {
          return { settings: DEFAULT_SETTINGS }
        },
        subscribe(handler) {
          subscriber = handler
          return () => {
            subscriber = undefined
          }
        },
      },
      scheduler: createScheduler().scheduler,
      get: () => DEFAULT_SETTINGS,
      set(next) {
        seen.push(next)
      },
    })

    sync.start()
    sync.reconnect()
    await flush()
    expect(seen.at(-1)?.opacity).toBe(0.8)
    releaseFirst?.({ settings: { ...DEFAULT_SETTINGS, opacity: 0.1 } })
    await flush()
    expect(seen.at(-1)?.opacity).toBe(0.8)
    expect(subscriber).toBeDefined()
  })
})
