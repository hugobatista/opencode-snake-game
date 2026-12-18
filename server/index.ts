import { spawn } from "node:child_process"
import { Plugin } from "@opencode/plugin"
import { clearDebug, debugPath, debugSize, writeDebug } from "./debug"
import { SnakeGameDebugRpc } from "./debug-rpc"
import { runDiagnostics } from "./diagnostics"
import {
  GameManager,
  resolveBinary,
  type GameChild,
  type ResolveResult,
  type SpawnFn,
} from "./game"
import { SnakeGameRpc } from "./rpc"
import type { StatusResponse } from "../gui/lib/contracts"
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  settingsEnvelope,
  type Settings,
} from "../gui/lib/settings"
import { PLUGIN_VERSION } from "./version"

const SETTINGS_KEY = "settings"
const WATCHDOG_INTERVAL_MS = 15_000
const EVENT_TYPES = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.status",
  "session.idle",
] as const

export type PluginDeps = {
  readonly spawn?: SpawnFn
  readonly resolve?: (settings: Settings) => ResolveResult
  readonly now?: () => number
}

const defaultSpawn: SpawnFn = (command, args, options) =>
  spawn(command, [...args], options) as unknown as GameChild

export function createPlugin(deps: PluginDeps = {}) {
  return Plugin.define({
    id: "snake-game",
    async setup(ctx) {
      let settings: Settings = sanitizeSettings(undefined)
      let storageError: unknown
      try {
        const stored = await ctx.storage.get(SETTINGS_KEY)
        settings = sanitizeSettings(stored)
        if (
          stored !== undefined &&
          JSON.stringify(stored) !== JSON.stringify(settings)
        ) {
          await ctx.storage.set(SETTINGS_KEY, settings).catch(() => {})
        }
      } catch (cause) {
        storageError = cause
      }

      function log(
        level: "debug" | "warn" | "error",
        message: string,
        details?: string,
      ): void {
        if (level === "debug" && !settings.debug) return
        writeDebug(level, message, details)
        if (level === "error") {
          console.error(`[snake-game] ${message}`, details ?? "")
        }
      }

      if (storageError !== undefined) {
        log(
          "error",
          "could not read settings",
          storageError instanceof Error
            ? storageError.message
            : String(storageError),
        )
      }

      const manager = new GameManager({
        spawn: deps.spawn ?? defaultSpawn,
        resolve: deps.resolve ?? ((next) => resolveBinary(next)),
        now: deps.now,
        log,
        onChange: () => {
          statusChanged?.()
        },
      })

      const controller = new AbortController()
      const active = new Set<string>()
      let timedOut = false
      let statusChanged: (() => void) | undefined
      let emitSettings: ((next: Settings) => void) | undefined

      function status(): StatusResponse {
        const binary = manager.lastBinary
        return {
          version: PLUGIN_VERSION,
          running: manager.running,
          command: binary?.command ?? "",
          source: binary?.source ?? "",
          lastError: manager.lastError ?? "",
          debugPath: debugPath(),
          debugBytes: debugSize(),
        }
      }

      async function refreshSettings(): Promise<Settings> {
        try {
          const stored = await ctx.storage.get(SETTINGS_KEY)
          settings = sanitizeSettings(stored ?? settings)
        } catch (cause) {
          log(
            "error",
            "could not refresh settings",
            cause instanceof Error ? cause.message : String(cause),
          )
        }
        return settings
      }

      async function startForSession(): Promise<void> {
        if (active.size === 0 || timedOut || manager.running) return
        const current = await refreshSettings()
        if (
          !current.enabled ||
          active.size === 0 ||
          timedOut ||
          manager.running
        ) {
          return
        }
        manager.start(current, "session")
      }

      function markStarted(sessionID: string): void {
        const wasEmpty = active.size === 0
        active.add(sessionID)
        if (wasEmpty) {
          timedOut = false
          void startForSession()
        }
      }

      function markEnded(sessionID: string): void {
        active.delete(sessionID)
        if (active.size === 0) {
          timedOut = false
          if (manager.currentReason === "session") manager.stop()
        }
      }

      async function watchdogTick(): Promise<void> {
        const current = await refreshSettings()
        if (!current.enabled) {
          if (manager.running) manager.stop()
          return
        }
        if (timedOut) return
        if (active.size === 0) {
          if (manager.currentReason === "session") manager.stop()
          return
        }
        if (
          manager.currentReason === "session" &&
          manager.runningForMs >= current.timeoutSeconds * 1_000
        ) {
          timedOut = true
          log(
            "warn",
            "watchdog stopped the game after the timeout",
            `${current.timeoutSeconds}s`,
          )
          manager.stop()
        }
      }

      const watchdog = setInterval(() => {
        void watchdogTick()
      }, WATCHDOG_INTERVAL_MS)
      ;(watchdog as { unref?: () => void }).unref?.()

      const registration = await ctx.rpc.register(SnakeGameRpc, {
        get: async () => settingsEnvelope(settings),

        set: async (input) => {
          const next = sanitizeSettings(
            (input as { settings?: unknown }).settings,
          )
          settings = next
          await ctx.storage.set(SETTINGS_KEY, next).catch((cause: unknown) => {
            log(
              "error",
              "could not persist settings",
              cause instanceof Error ? cause.message : String(cause),
            )
          })
          if (!next.enabled) manager.stop()
          if (next.enabled) void startForSession()
          emitSettings?.(next)
          log("debug", "settings saved", JSON.stringify(next))
          return settingsEnvelope(settings)
        },

        reset: async () => {
          settings = { ...DEFAULT_SETTINGS }
          await ctx.storage.remove(SETTINGS_KEY).catch(() => {})
          if (manager.currentReason === "session") manager.stop()
          if (settings.enabled) void startForSession()
          emitSettings?.(settings)
          log("debug", "settings reset")
          return settingsEnvelope(settings)
        },

        version: async () => ({ version: PLUGIN_VERSION }),

        status: async () => status(),

        play: async () => {
          const current = await refreshSettings()
          if (current.enabled) manager.start(current, "manual")
          return status()
        },

        stop: async () => {
          manager.stop()
          return status()
        },

        diagnose: async () => runDiagnostics(settings),

        clearDebug: async () => {
          clearDebug()
          return status()
        },
      })

      emitSettings = (next) => {
        void registration.events
          .emit("updated", settingsEnvelope(next))
          .catch(() => {})
      }
      statusChanged = () => {
        void registration.events.emit("statusChanged", status()).catch(() => {})
      }

      const debugRegistration = await ctx.rpc.register(SnakeGameDebugRpc, {
        info: async () => ({ path: debugPath(), bytes: debugSize() }),
        write: async (input) => {
          const value = input as {
            level?: unknown
            message?: unknown
            details?: unknown
          }
          if (
            (value.level === "debug" ||
              value.level === "warn" ||
              value.level === "error") &&
            typeof value.message === "string"
          ) {
            writeDebug(
              value.level,
              value.message,
              typeof value.details === "string" ? value.details : undefined,
            )
          }
          return {}
        },
        clear: async () => {
          clearDebug()
          return {}
        },
      })

      void (async () => {
        try {
          for await (const event of ctx.event.subscribe({
            types: EVENT_TYPES,
            signal: controller.signal,
          })) {
            switch (event.type) {
              case "session.execution.started":
                markStarted(event.data.sessionID)
                break
              case "session.execution.succeeded":
              case "session.execution.failed":
              case "session.execution.interrupted":
              case "session.idle":
                markEnded(event.data.sessionID)
                break
              case "session.status":
                if (event.data.status.type === "idle") {
                  markEnded(event.data.sessionID)
                } else {
                  // `busy` and `retry` both mean the session is still working.
                  markStarted(event.data.sessionID)
                }
                break
            }
          }
        } catch (cause) {
          if (!controller.signal.aborted) {
            log(
              "error",
              "event subscription failed",
              cause instanceof Error ? cause.message : String(cause),
            )
          }
        }
      })()

      log("debug", "plugin ready", `v${PLUGIN_VERSION}`)

      return async () => {
        controller.abort()
        clearInterval(watchdog)
        manager.dispose()
        await registration.dispose()
        await debugRegistration.dispose()
        log("debug", "plugin unloaded")
      }
    },
  })
}

export default createPlugin()
