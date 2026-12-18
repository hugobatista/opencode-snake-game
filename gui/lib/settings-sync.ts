import { errorMessage } from "./rpc"
import {
  sanitizeSettings,
  settingsEqual,
  settingsFromEnvelope,
  type Settings,
} from "./settings"

export type SettingsTransport = {
  load(): Promise<unknown>
  save(settings: Settings): Promise<unknown>
  reset(): Promise<unknown>
  subscribe(handler: (payload: unknown) => void): () => void
}

export type SettingsScheduler = {
  delay(milliseconds: number, callback: () => void): () => void
}

export type SettingsUpdateSource = "local" | "reset" | "remote"

export type SettingsSyncOptions = {
  readonly transport: SettingsTransport
  readonly scheduler: SettingsScheduler
  /** The current local value; updated before each notification. */
  readonly get: () => Settings
  readonly set: (next: Settings, source: SettingsUpdateSource) => void
  readonly debounceMs?: number
  readonly onLoadError?: (message: string) => void
  readonly onSaveError?: (message: string) => void
}

export type SettingsSync = {
  start(): void
  reconnect(): void
  /** Active server changed: cancel pending writes and discard in-flight results. */
  switchServer(): void
  refresh(force?: boolean): Promise<void>
  update(next: Settings): void
  reset(): Promise<void>
  stop(): void
}

const DEFAULT_DEBOUNCE_MS = 200

/**
 * Transport-agnostic settings sync. Local edits are optimistic and debounced,
 * queued saves are serialized, the server's own `updated` echo is ignored and
 * skipped remote events trigger a refresh once pending writes drain.
 */
export function createSettingsSync(options: SettingsSyncOptions): SettingsSync {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
  let current = sanitizeSettings(options.get())
  let stopped = false
  let unsubscribe: (() => void) | undefined
  let saveTimer: (() => void) | undefined
  const pendingByEpoch: Record<number, number> = {}
  const resettingByEpoch: Record<number, boolean> = {}
  let skippedEvent = false
  let revision = 0
  let generation = 0
  let epoch = 0
  let saveChain: Promise<void> = Promise.resolve()

  function addPending(operationEpoch: number): void {
    pendingByEpoch[operationEpoch] = (pendingByEpoch[operationEpoch] ?? 0) + 1
  }

  function removePending(operationEpoch: number): void {
    const next = (pendingByEpoch[operationEpoch] ?? 0) - 1
    if (next > 0) pendingByEpoch[operationEpoch] = next
    else delete pendingByEpoch[operationEpoch]
  }

  function isPending(): boolean {
    return (
      saveTimer !== undefined ||
      (pendingByEpoch[epoch] ?? 0) > 0 ||
      resettingByEpoch[epoch] === true
    )
  }

  function apply(next: Settings, source: SettingsUpdateSource): void {
    current = next
    revision += 1
    options.set(next, source)
  }

  function scheduleDrainCheck(): void {
    if (stopped || isPending() || !skippedEvent) return
    skippedEvent = false
    void refresh()
  }

  function acceptEvent(payload: unknown): void {
    if (stopped) return
    const next = settingsFromEnvelope(payload)
    if (settingsEqual(next, current)) return
    if (isPending()) {
      skippedEvent = true
      return
    }
    apply(next, "remote")
  }

  function flushSave(): void {
    if (stopped) return
    const value = current
    const sentRevision = revision
    const operationEpoch = epoch
    addPending(operationEpoch)
    const operation = saveChain.then(async () => {
      if (stopped || operationEpoch !== epoch) return
      try {
        const saved = settingsFromEnvelope(await options.transport.save(value))
        if (stopped || operationEpoch !== epoch) return
        if (revision === sentRevision && saveTimer === undefined) {
          apply(saved, "remote")
        }
      } catch (cause) {
        if (stopped || operationEpoch !== epoch) return
        options.onSaveError?.(errorMessage(cause))
        // A newer local edit (pending debounce, or a queued reset) owns the
        // optimistic value now; forcing a reload here would discard it.
        if (revision === sentRevision && saveTimer === undefined) {
          await refresh(true)
        }
      }
    })
    saveChain = operation.finally(() => {
      removePending(operationEpoch)
      scheduleDrainCheck()
    })
  }

  function update(next: Settings): void {
    if (stopped) return
    const value = sanitizeSettings(next)
    apply(value, "local")
    saveTimer?.()
    const scheduledEpoch = epoch
    saveTimer = options.scheduler.delay(debounceMs, () => {
      saveTimer = undefined
      if (scheduledEpoch !== epoch) return
      flushSave()
    })
  }

  async function refresh(force = false): Promise<void> {
    const token = generation
    const startRevision = revision
    try {
      const next = settingsFromEnvelope(await options.transport.load())
      if (stopped || token !== generation) return
      if (!force && (isPending() || revision !== startRevision)) {
        if (isPending()) skippedEvent = true
        return
      }
      apply(next, "remote")
    } catch (cause) {
      if (!stopped && token === generation) {
        options.onLoadError?.(errorMessage(cause))
      }
    }
  }

  async function reset(): Promise<void> {
    if (stopped || resettingByEpoch[epoch] === true) return
    saveTimer?.()
    saveTimer = undefined
    const operationEpoch = epoch
    resettingByEpoch[operationEpoch] = true
    const optimistic = sanitizeSettings(undefined)
    apply(optimistic, "reset")
    const sentRevision = revision
    addPending(operationEpoch)
    const operation = saveChain.then(async () => {
      if (stopped || operationEpoch !== epoch) return
      try {
        const saved = settingsFromEnvelope(await options.transport.reset())
        if (stopped || operationEpoch !== epoch) return
        if (revision === sentRevision && saveTimer === undefined) {
          apply(saved, "remote")
        }
      } catch (cause) {
        if (stopped || operationEpoch !== epoch) return
        options.onSaveError?.(errorMessage(cause))
        if (revision === sentRevision && saveTimer === undefined) {
          await refresh(true)
        }
      }
    })
    saveChain = operation.finally(() => {
      removePending(operationEpoch)
      delete resettingByEpoch[operationEpoch]
      scheduleDrainCheck()
    })
    await saveChain
  }

  function start(): void {
    if (stopped) {
      stopped = false
    }
    generation += 1
    if (unsubscribe === undefined) {
      try {
        unsubscribe = options.transport.subscribe(acceptEvent)
      } catch (cause) {
        options.onLoadError?.(errorMessage(cause))
      }
    }
    void refresh()
  }

  function reconnect(): void {
    if (stopped) return
    generation += 1
    void refresh()
  }

  function switchServer(): void {
    if (stopped) return
    epoch += 1
    generation += 1
    saveTimer?.()
    saveTimer = undefined
    skippedEvent = false
    // Old-server requests must not delay writes to the newly active server.
    saveChain = Promise.resolve()
    // Never leave the previous server's settings on screen while the new one
    // is loading, especially if that load fails.
    apply(sanitizeSettings(undefined), "remote")
    void refresh()
  }

  return {
    start,
    reconnect,
    switchServer,
    refresh,
    update,
    reset,
    stop() {
      stopped = true
      generation += 1
      saveTimer?.()
      saveTimer = undefined
      const stop = unsubscribe
      unsubscribe = undefined
      stop?.()
    },
  }
}
