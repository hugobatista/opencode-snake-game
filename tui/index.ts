import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { SnakeGameRpc } from "./rpc"
import type { Diagnostics, StatusResponse } from "../gui/lib/contracts"
import {
  formatSeconds,
  onOff,
  sanitizeSettings,
  settingsFromEnvelope,
  type Settings,
} from "../gui/lib/settings"

type Choice =
  | "enabled"
  | "opacity"
  | "tickMs"
  | "cellSize"
  | "initialLetters"
  | "letterCount"
  | "spawnIntervalMs"
  | "timeoutSeconds"
  | "command"
  | "play"
  | "stop"
  | "status"
  | "diagnostics"
  | "debug"
  | "clearDebug"
  | "reset"
  | "done"

type RpcClient = NonNullable<ReturnType<typeof rpcFor>>

function rpcFor(ctx: Context) {
  if (typeof ctx.client.rpc !== "function") return undefined
  return ctx.client.rpc(SnakeGameRpc)
}

function callOptions(ctx: Context) {
  const directory = ctx.location?.directory
  return directory === undefined ? {} : { location: { directory } }
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message !== "") return cause.message
  if (cause !== null && typeof cause === "object" && "message" in cause) {
    const message = (cause as { message?: unknown }).message
    if (message !== undefined && message !== null) {
      const text = String(message)
      if (text !== "") return text
    }
  }
  return String(cause)
}

async function load(
  ctx: Context,
): Promise<{ client: RpcClient; settings: Settings; status: StatusResponse } | undefined> {
  const client = rpcFor(ctx)
  if (client === undefined) {
    await ctx.ui.dialog.alert({
      title: "Snake game",
      message:
        "The snake-game server plugin is not available. Keep the package in opencode.json plugins, not only in cli.json.",
    })
    return undefined
  }
  try {
    const [envelope, status] = await Promise.all([
      client.get({}, callOptions(ctx)),
      client.status({}, callOptions(ctx)),
    ])
    return {
      client,
      settings: settingsFromEnvelope(envelope),
      status: status as StatusResponse,
    }
  } catch (cause) {
    await ctx.ui.dialog.alert({
      title: "Snake game",
      message: `Could not read the snake-game settings: ${errorMessage(cause)}`,
    })
    return undefined
  }
}

async function save(
  ctx: Context,
  client: RpcClient,
  next: Settings,
): Promise<void> {
  try {
    await client.set({ settings: sanitizeSettings(next) }, callOptions(ctx))
  } catch (cause) {
    ctx.ui.toast.show({
      message: `Snake game settings: ${errorMessage(cause)}`,
      variant: "error",
    })
  }
}

async function promptNumber(
  ctx: Context,
  title: string,
  description: string,
  current: number,
  min: number,
  max: number,
  integer: boolean,
): Promise<number | undefined> {
  const value = await ctx.ui.dialog.prompt({
    title,
    description,
    value: String(current),
  })
  if (value === undefined) return undefined
  const parsed = integer ? Number.parseInt(value, 10) : Number.parseFloat(value)
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    await ctx.ui.dialog.alert({
      title: "Invalid value",
      message: `Use a number between ${min} and ${max}. No change was saved.`,
    })
    return undefined
  }
  return integer ? Math.round(parsed) : parsed
}

function statusMessage(status: StatusResponse): string {
  const binary =
    status.command === ""
      ? "not found"
      : `${status.command} (${status.source || "unknown"})`
  return [
    `Running: ${onOff(status.running)}`,
    `Executable: ${binary}`,
    `Plugin version: ${status.version}`,
    `Last error: ${status.lastError || "none"}`,
    `Debug log: ${status.debugPath} (${status.debugBytes} bytes)`,
  ].join("\n")
}

function diagnosticsMessage(result: Diagnostics): string {
  return result.checks
    .map((check) => {
      const icon =
        check.status === "ok" ? "✓" : check.status === "warn" ? "!" : "✗"
      return `${icon} ${check.label}: ${check.details}`
    })
    .join("\n")
}

export default Plugin.define({
  id: "snake-game",
  setup(ctx: Context) {
    // `mode: "global"` is required for palette and slash commands.
    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "snake-game.settings",
          title: "Snake game settings",
          description: "Overlay opacity, speed, letters, play now",
          group: "Snake game",
          bind: false,
          palette: true,
          slash: { name: "snake-game", aliases: ["snake"] },
          run: () => openSnakeGame(ctx),
        },
      ],
    }))
  },
})

async function openSnakeGame(ctx: Context): Promise<void> {
  for (;;) {
    const loaded = await load(ctx)
    if (loaded === undefined) return
    const { client, settings, status } = loaded

    if (!settings.enabled) {
      const choice = await ctx.ui.dialog.select<"enabled" | "done">({
        title: "Snake game settings",
        options: [
          {
            title: "Enabled",
            value: "enabled",
            description: "off",
            category: "General",
          },
          {
            title: "Version",
            value: "done",
            description: `v${status.version}`,
            category: "About",
            disabled: true,
          },
          { title: "Done", value: "done", category: "Actions" },
        ],
      })
      if (choice === "enabled") {
        await save(ctx, client, { ...settings, enabled: true })
      }
      return
    }

    const choice = await ctx.ui.dialog.select<Choice>({
      title: "Snake game settings",
      placeholder: "Filter settings",
      options: [
        {
          title: "Enabled",
          value: "enabled",
          description: onOff(settings.enabled),
          category: "General",
        },
        {
          title: "Opacity",
          value: "opacity",
          description: String(settings.opacity),
          category: "Overlay",
        },
        {
          title: "Speed",
          value: "tickMs",
          description: `${settings.tickMs} ms per step`,
          category: "Game",
        },
        {
          title: "Cell size",
          value: "cellSize",
          description: `${settings.cellSize} px`,
          category: "Game",
        },
        {
          title: "Initial letters",
          value: "initialLetters",
          description: String(settings.initialLetters),
          category: "Game",
        },
        {
          title: "Maximum letters",
          value: "letterCount",
          description: String(settings.letterCount),
          category: "Game",
        },
        {
          title: "Spawn interval",
          value: "spawnIntervalMs",
          description: `${settings.spawnIntervalMs} ms`,
          category: "Game",
        },
        {
          title: "Watchdog timeout",
          value: "timeoutSeconds",
          description: formatSeconds(settings.timeoutSeconds),
          category: "Process",
        },
        {
          title: "Game command",
          value: "command",
          description: settings.command || "automatic",
          category: "Process",
        },
        {
          title: status.running ? "Stop game" : "Play now",
          value: status.running ? "stop" : "play",
          category: "Actions",
        },
        {
          title: "Debug logging",
          value: "debug",
          description: onOff(settings.debug),
          category: "Debug",
        },
        {
          title: "Clear debug log",
          value: "clearDebug",
          description: `${status.debugBytes} bytes`,
          category: "Debug",
        },
        {
          title: "Run diagnostics",
          value: "diagnostics",
          description: "Python, game, display and plugin",
          category: "Diagnostics",
        },
        {
          title: "Reset settings",
          value: "reset",
          category: "Reset",
        },
        {
          title: "Status",
          value: "status",
          description: status.running ? "running" : "stopped",
          category: "About",
        },
        {
          title: "Version",
          value: "done",
          description: `v${status.version}`,
          category: "About",
          disabled: true,
        },
        { title: "Done", value: "done", category: "Actions" },
      ],
    })

    switch (choice) {
      case "done":
        return
      case "enabled":
        await save(ctx, client, { ...settings, enabled: !settings.enabled })
        break
      case "opacity": {
        const value = await promptNumber(
          ctx,
          "Opacity",
          "Window opacity (0.05-1.0).",
          settings.opacity,
          0.05,
          1,
          false,
        )
        if (value !== undefined) await save(ctx, client, { ...settings, opacity: value })
        break
      }
      case "tickMs": {
        const value = await promptNumber(
          ctx,
          "Speed",
          "Milliseconds between snake steps (lower is faster).",
          settings.tickMs,
          20,
          2_000,
          true,
        )
        if (value !== undefined) await save(ctx, client, { ...settings, tickMs: value })
        break
      }
      case "cellSize": {
        const value = await promptNumber(
          ctx,
          "Cell size",
          "Grid cell size in pixels (8-128).",
          settings.cellSize,
          8,
          128,
          true,
        )
        if (value !== undefined) await save(ctx, client, { ...settings, cellSize: value })
        break
      }
      case "initialLetters": {
        const value = await promptNumber(
          ctx,
          "Initial letters",
          `Letters placed when the game starts (0-${settings.letterCount}).`,
          settings.initialLetters,
          0,
          settings.letterCount,
          true,
        )
        if (value !== undefined) {
          await save(ctx, client, { ...settings, initialLetters: value })
        }
        break
      }
      case "letterCount": {
        const value = await promptNumber(
          ctx,
          "Maximum letters",
          "Maximum letters on screen (1-500).",
          settings.letterCount,
          1,
          500,
          true,
        )
        if (value !== undefined) {
          await save(ctx, client, {
            ...settings,
            letterCount: value,
            initialLetters: Math.min(settings.initialLetters, value),
          })
        }
        break
      }
      case "spawnIntervalMs": {
        const value = await promptNumber(
          ctx,
          "Spawn interval",
          "Milliseconds between new letters (250-60000).",
          settings.spawnIntervalMs,
          250,
          60_000,
          true,
        )
        if (value !== undefined) {
          await save(ctx, client, { ...settings, spawnIntervalMs: value })
        }
        break
      }
      case "timeoutSeconds": {
        const value = await promptNumber(
          ctx,
          "Watchdog timeout",
          "Seconds before a lost stop event is corrected (5-3600).",
          settings.timeoutSeconds,
          5,
          3_600,
          true,
        )
        if (value !== undefined) {
          await save(ctx, client, { ...settings, timeoutSeconds: value })
        }
        break
      }
      case "command": {
        const value = await ctx.ui.dialog.prompt({
          title: "Game command",
          description:
            "Path to the game executable. Leave empty to use opencode-snake-game on PATH.",
          value: settings.command,
        })
        if (value !== undefined) {
          await save(ctx, client, { ...settings, command: value.trim() })
        }
        break
      }
      case "play":
      case "stop":
        try {
          const next = (
            choice === "play"
              ? await client.play({}, callOptions(ctx))
              : await client.stop({}, callOptions(ctx))
          ) as StatusResponse
          ctx.ui.toast.show({
            message:
              choice === "play"
                ? next.running
                  ? "Snake game started"
                  : next.lastError || "Could not start the snake game"
                : "Snake game stopped",
            variant: choice === "play" && !next.running ? "error" : "success",
          })
        } catch (cause) {
          ctx.ui.toast.show({
            message: `Snake game: ${errorMessage(cause)}`,
            variant: "error",
          })
        }
        break
      case "status":
        await ctx.ui.dialog.alert({
          title: "Snake game status",
          message: statusMessage(status),
        })
        break
      case "diagnostics":
        try {
          const result = (await client.diagnose({}, callOptions(ctx))) as Diagnostics
          await ctx.ui.dialog.alert({
            title: "Snake game diagnostics",
            message: diagnosticsMessage(result),
          })
        } catch (cause) {
          ctx.ui.toast.show({
            message: `Snake game: ${errorMessage(cause)}`,
            variant: "error",
          })
        }
        break
      case "debug":
        await save(ctx, client, { ...settings, debug: !settings.debug })
        break
      case "clearDebug":
        try {
          await client.clearDebug({}, callOptions(ctx))
          ctx.ui.toast.show({
            message: "Snake game debug log cleared",
            variant: "success",
          })
        } catch (cause) {
          ctx.ui.toast.show({
            message: `Snake game: ${errorMessage(cause)}`,
            variant: "error",
          })
        }
        break
      case "reset": {
        const confirmed = await ctx.ui.dialog.confirm({
          title: "Reset snake game settings?",
          message:
            "Restore the default opacity, speed, letters and process settings?",
          label: { confirm: "Reset", cancel: "Cancel" },
        })
        if (confirmed) {
          try {
            await client.reset({}, callOptions(ctx))
            ctx.ui.toast.show({
              message: "Snake game settings reset",
              variant: "success",
            })
          } catch (cause) {
            ctx.ui.toast.show({
              message: `Snake game: ${errorMessage(cause)}`,
              variant: "error",
            })
          }
        }
        break
      }
    }
  }
}
