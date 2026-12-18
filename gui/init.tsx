import plugin from "@opencode/plugin"
import {
  controlContract,
  debugContract,
  type DebugInfo,
  type Diagnostics,
  type StatusResponse,
} from "./lib/contracts"
import { formatBytes } from "./lib/format"
import {
  diagnosticColor,
  diagnosticGlyph,
  parseDebugInfo,
  parseDiagnostics,
  parseStatus,
  parseVersion,
} from "./lib/parse"
import { errorMessage, rpcOutput, unwrapEventPayload } from "./lib/rpc"
import {
  createSettingsSync,
  type SettingsScheduler,
  type SettingsTransport,
  type SettingsUpdateSource,
} from "./lib/settings-sync"
import {
  SETTINGS_LIMITS,
  sanitizeSettings,
  settingsEnvelope,
  type Settings,
} from "./lib/settings"

const SAVE_DEBOUNCE_MS = 200

const SETTINGS_ENTRIES: SettingEntry[] = [
  {
    id: "snake-game",
    title: "Snake game",
    description: "Overlay opacity, speed, letters and process settings",
    keywords: "snake game overlay python",
  },
  {
    id: "snake-game-enabled",
    title: "Enabled",
    description: "Start the game while sessions run",
  },
  {
    id: "snake-game-opacity",
    title: "Opacity",
    description: "Overlay window opacity",
  },
  {
    id: "snake-game-speed",
    title: "Speed",
    description: "Milliseconds per snake step",
  },
  {
    id: "snake-game-cell-size",
    title: "Cell size",
    description: "Grid cell size in pixels",
  },
  {
    id: "snake-game-initial-letters",
    title: "Initial letters",
    description: "Letters placed when the game starts",
  },
  {
    id: "snake-game-letter-count",
    title: "Maximum letters",
    description: "Maximum letters on screen",
  },
  {
    id: "snake-game-spawn-interval",
    title: "Spawn interval",
    description: "Milliseconds between new letters",
  },
  {
    id: "snake-game-timeout",
    title: "Watchdog timeout",
    description: "Seconds before a lost stop event is corrected",
  },
  {
    id: "snake-game-command",
    title: "Game command",
    description: "Path to the game executable",
  },
  {
    id: "snake-game-play",
    title: "Play now",
    description: "Start or stop the overlay manually",
  },
  {
    id: "snake-game-debug",
    title: "Debug logging",
    description: "Write [snake-game] lines to the server log file",
  },
  {
    id: "snake-game-debug-path",
    title: "Log file",
    description: "Path of the debug log on the server",
  },
  {
    id: "snake-game-debug-clear",
    title: "Clear debug log",
    description: "Remove the current debug log file",
  },
  {
    id: "snake-game-diagnostics",
    title: "Run diagnostics",
    description: "Check Python, the game, the display and the plugin",
  },
  {
    id: "snake-game-reset",
    title: "Reset settings",
    description: "Restore the built-in settings",
  },
]

type NumericSettingsField = keyof typeof SETTINGS_LIMITS

function parseNumericText(
  text: string,
  field: NumericSettingsField,
  maxOverride?: number,
): number | undefined {
  const limits = SETTINGS_LIMITS[field]
  const trimmed = text.trim()
  if (trimmed === "") return undefined
  const value = Number(trimmed)
  const max = maxOverride ?? limits.max
  if (
    !Number.isFinite(value) ||
    value < limits.min ||
    value > max ||
    (limits.integer && !Number.isInteger(value))
  ) {
    return undefined
  }
  return value
}

type Settled<T> = { ok: true; value: T } | { ok: false }

async function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await promise }
  } catch {
    return { ok: false }
  }
}

/**
 * The host reads the entry module's CommonJS `module.exports` and checks `__half`
 * on that value directly. An ESM `export default` would be lowered to
 * `exports.default` and fail plugin startup, so keep this assignment CJS.
 */
module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Servers = ctx.GetService("Servers")
  const Sessions = ctx.GetService("Sessions")
  const Layout = ctx.GetService("Layout")
  const Dialog = ctx.GetService("Dialog")
  const Toast = ctx.GetService("Toast")
  const System = ctx.GetService("System")

  const changed = ctx.CreateSignal()

  let settings = sanitizeSettings(undefined)
  let settingsError: string | undefined
  let status: StatusResponse | undefined
  let diagnostics: Diagnostics | undefined
  let debugInfo: DebugInfo | undefined
  let version: string | undefined
  let busy = false
  let started = false
  let metaGeneration = 0
  let serverGeneration = 0
  let activeServerKey = Servers.Current()

  const editors = {
    opacity: ctx.CreateEditor(String(settings.opacity)),
    tickMs: ctx.CreateEditor(String(settings.tickMs)),
    cellSize: ctx.CreateEditor(String(settings.cellSize)),
    initialLetters: ctx.CreateEditor(String(settings.initialLetters)),
    letterCount: ctx.CreateEditor(String(settings.letterCount)),
    spawnIntervalMs: ctx.CreateEditor(String(settings.spawnIntervalMs)),
    timeoutSeconds: ctx.CreateEditor(String(settings.timeoutSeconds)),
    command: ctx.CreateEditor(settings.command),
  }

  let syncingEditors = false

  function setEditorText(editor: Editor, text: string): void {
    if (editor.Text() === text) return
    syncingEditors = true
    try {
      editor.SetText(text)
    } finally {
      syncingEditors = false
    }
  }

  function syncEditors(next: Settings): void {
    const syncNumber = (
      editor: Editor,
      field: NumericSettingsField,
      value: number,
      maxOverride?: number,
    ) => {
      const text = String(value)
      if (editor.Text() === text) return
      if (
        editor.Focused() &&
        parseNumericText(editor.Text(), field, maxOverride) === value
      ) {
        return
      }
      setEditorText(editor, text)
    }

    syncNumber(editors.opacity, "opacity", next.opacity)
    syncNumber(editors.tickMs, "tickMs", next.tickMs)
    syncNumber(editors.cellSize, "cellSize", next.cellSize)
    syncNumber(
      editors.initialLetters,
      "initialLetters",
      next.initialLetters,
      next.letterCount,
    )
    syncNumber(editors.letterCount, "letterCount", next.letterCount)
    syncNumber(
      editors.spawnIntervalMs,
      "spawnIntervalMs",
      next.spawnIntervalMs,
    )
    syncNumber(editors.timeoutSeconds, "timeoutSeconds", next.timeoutSeconds)
    const command = next.command
    if (editors.command.Text() !== command) {
      if (!(editors.command.Focused() && editors.command.Text().trim() === command)) {
        setEditorText(editors.command, command)
      }
    }
  }

  function showToast(
    title: string,
    description: string,
    variant: "default" | "error" = "default",
  ): void {
    Toast.Show({ title, description, variant })
  }

  function showError(description: string, cause?: unknown): void {
    showToast(
      "Snake game",
      cause === undefined
        ? description
        : `${description}: ${errorMessage(cause)}`,
      "error",
    )
  }

  async function callControl(
    method: string,
    input: unknown = {},
  ): Promise<unknown> {
    return rpcOutput(
      await Server.RpcAsync(controlContract.id, method, input),
    )
  }

  async function callDebug(method: string, input: unknown = {}): Promise<unknown> {
    return rpcOutput(await Server.RpcAsync(debugContract.id, method, input))
  }

  const scheduler: SettingsScheduler = {
    delay(milliseconds, callback) {
      const handle = task.delay(milliseconds / 1_000, callback)
      return () => {
        handle.cancel()
      }
    },
  }

  const transport: SettingsTransport = {
    async load() {
      return callControl("get")
    },
    async save(next) {
      return callControl("set", settingsEnvelope(next))
    },
    async reset() {
      return callControl("reset")
    },
    subscribe(handler) {
      const connection = Server.OnEvent(
        `rpc.${controlContract.id}.updated`,
      ).Connect((event) => {
        if (activeServerKey !== null && event.serverId !== activeServerKey) return
        handler(unwrapEventPayload(event.data))
      })
      return () => {
        connection.Disconnect()
      }
    },
  }

  const sync = createSettingsSync({
    transport,
    scheduler,
    debounceMs: SAVE_DEBOUNCE_MS,
    get: () => settings,
    set(next, source: SettingsUpdateSource) {
      settings = next
      settingsError = undefined
      if (source !== "local") syncEditors(next)
      changed.Fire()
    },
    onLoadError(message) {
      settingsError = message
      changed.Fire()
    },
    onSaveError(message) {
      settingsError = message
      changed.Fire()
      showToast(
        "Snake game settings",
        "Could not save the shared settings. Showing the server's values.",
        "error",
      )
    },
  })

  function updateSettings(mutate: (next: Settings) => void): void {
    const next = { ...settings }
    mutate(next)
    sync.update(next)
  }

  function updateNumeric(
    field: NumericSettingsField,
    value: number,
    after?: (next: Settings) => void,
  ): void {
    if (settings[field] === value) return
    const next = { ...settings, [field]: value }
    after?.(next)
    sync.update(next)
  }

  editors.opacity.Changed.Connect((text) => {
    if (syncingEditors) return
    const value = parseNumericText(text, "opacity")
    if (value === undefined) changed.Fire()
    else updateNumeric("opacity", value)
  })
  editors.tickMs.Changed.Connect((text) => {
    if (syncingEditors) return
    const value = parseNumericText(text, "tickMs")
    if (value === undefined) changed.Fire()
    else updateNumeric("tickMs", value)
  })
  editors.cellSize.Changed.Connect((text) => {
    if (syncingEditors) return
    const value = parseNumericText(text, "cellSize")
    if (value === undefined) changed.Fire()
    else updateNumeric("cellSize", value)
  })
  editors.initialLetters.Changed.Connect((text) => {
    if (syncingEditors) return
    const value = parseNumericText(text, "initialLetters", settings.letterCount)
    if (value === undefined) changed.Fire()
    else updateNumeric("initialLetters", value)
  })
  editors.letterCount.Changed.Connect((text) => {
    if (syncingEditors) return
    const value = parseNumericText(text, "letterCount")
    if (value === undefined) {
      changed.Fire()
      return
    }
    updateNumeric("letterCount", value, (next) => {
      if (next.initialLetters > value) {
        next.initialLetters = value
        setEditorText(editors.initialLetters, String(value))
      }
    })
  })
  editors.spawnIntervalMs.Changed.Connect((text) => {
    if (syncingEditors) return
    const value = parseNumericText(text, "spawnIntervalMs")
    if (value === undefined) changed.Fire()
    else updateNumeric("spawnIntervalMs", value)
  })
  editors.timeoutSeconds.Changed.Connect((text) => {
    if (syncingEditors) return
    const value = parseNumericText(text, "timeoutSeconds")
    if (value === undefined) changed.Fire()
    else updateNumeric("timeoutSeconds", value)
  })
  editors.command.Changed.Connect((text) => {
    if (syncingEditors) return
    const command = text.trim()
    if (command !== settings.command) {
      sync.update({ ...settings, command })
    }
  })

  function numericInvalid(
    field: NumericSettingsField,
    maxOverride?: number,
  ): boolean {
    const editor = editors[field]
    return parseNumericText(editor.Text(), field, maxOverride) === undefined
  }

  async function refreshMeta(): Promise<void> {
    const token = ++metaGeneration
    const versionPending = settle(callControl("version"))
    const statusPending = settle(callControl("status"))
    const debugPending = settle(callDebug("info"))
    const versionResult = await versionPending
    const statusResult = await statusPending
    const debugResult = await debugPending
    if (token !== metaGeneration) return

    version = versionResult.ok
      ? (parseVersion(versionResult.value) ?? "")
      : (version ?? "")
    if (statusResult.ok) {
      const next = parseStatus(statusResult.value)
      if (next !== undefined) status = next
    }
    if (debugResult.ok) {
      const next = parseDebugInfo(debugResult.value)
      if (next !== undefined) debugInfo = next
    }
    changed.Fire()
  }

  async function refreshDebugInfo(): Promise<void> {
    const generation = serverGeneration
    try {
      const next = parseDebugInfo(await callDebug("info"))
      if (next !== undefined && generation === serverGeneration) {
        debugInfo = next
        changed.Fire()
      }
    } catch {
      // The Connection section reports an unreachable server.
    }
  }

  async function retry(): Promise<void> {
    await sync.refresh(true)
    await refreshMeta()
  }

  async function run(action: "play" | "stop"): Promise<void> {
    if (busy) return
    const generation = serverGeneration
    busy = true
    changed.Fire()
    try {
      const next = parseStatus(await callControl(action))
      if (generation !== serverGeneration) return
      if (next !== undefined) {
        status = next
        changed.Fire()
      }
    } catch (cause) {
      if (generation !== serverGeneration) return
      showError(
        action === "play"
          ? "Could not start the game"
          : "Could not stop the game",
        cause,
      )
    } finally {
      if (generation === serverGeneration) {
        busy = false
        changed.Fire()
      }
    }
  }

  async function diagnose(): Promise<void> {
    if (busy) return
    const generation = serverGeneration
    busy = true
    changed.Fire()
    try {
      const next = parseDiagnostics(await callControl("diagnose"))
      if (generation !== serverGeneration) return
      if (next === undefined) throw new Error("Unexpected diagnostics response")
      diagnostics = next
      changed.Fire()
    } catch (cause) {
      if (generation !== serverGeneration) return
      showError("Could not run diagnostics", cause)
    } finally {
      if (generation === serverGeneration) {
        busy = false
        changed.Fire()
      }
    }
  }

  async function resetSettings(): Promise<void> {
    const generation = serverGeneration
    try {
      const confirmed = await Dialog.ConfirmAsync({
        title: "Reset settings?",
        body: "Restore the built-in snake game settings. No game data is stored.",
        confirmLabel: "Reset",
        cancelLabel: "Cancel",
        destructive: true,
      })
      if (confirmed && generation === serverGeneration) await sync.reset()
    } catch (cause) {
      if (generation === serverGeneration) {
        showError("Could not reset settings", cause)
      }
    }
  }

  function copyDebugPath(): void {
    const path = debugInfo?.path
    if (path === undefined) return
    try {
      System.CopyText(path)
      showToast("Snake game", "Debug log path copied to the clipboard.")
    } catch {
      showToast("Snake game", "Could not copy the debug log path.", "error")
    }
  }

  function revealDebugPath(): void {
    const path = debugInfo?.path
    if (path === undefined) return
    try {
      System.Reveal(path)
    } catch {
      copyDebugPath()
    }
  }

  async function clearDebugLog(): Promise<void> {
    const generation = serverGeneration
    try {
      await callDebug("clear")
      if (generation !== serverGeneration) return
      await refreshDebugInfo()
      if (generation !== serverGeneration) return
      showToast("Snake game", "Debug log cleared.")
    } catch {
      if (generation === serverGeneration) {
        showToast("Snake game", "Could not clear the debug log.", "error")
      }
    }
  }

  function checkActiveServer(): void {
    const next = Servers.Current()
    if (next === activeServerKey) return
    activeServerKey = next
    metaGeneration += 1
    serverGeneration += 1
    busy = false
    version = undefined
    status = undefined
    diagnostics = undefined
    debugInfo = undefined
    changed.Fire()
    if (!started) return
    sync.switchServer()
    void refreshMeta()
  }

  Server.OnEvent(`rpc.${controlContract.id}.statusChanged`).Connect((event) => {
    if (activeServerKey !== null && event.serverId !== activeServerKey) return
    const next = parseStatus(unwrapEventPayload(event.data))
    if (next !== undefined) {
      status = next
      changed.Fire()
    }
  })

  Server.Connected.Connect((connected) => {
    if (!connected || !started) return
    sync.reconnect()
    void refreshMeta()
  })

  Servers.Changed.Connect(checkActiveServer)
  Sessions.RoutedChanged.Connect(checkActiveServer)

  task.defer(() => {
    started = true
    sync.start()
    void refreshMeta()
  })

  function buildPage(): UiNode {
    const rowWidth = 100
    const gameStatus = status
    const diagnosticsResult = diagnostics
    const debug = debugInfo
    const statusLine =
      status === undefined
        ? "Loading…"
        : `${status.running ? `running: ${status.command || "unknown"}` : "stopped"}${
            status.lastError ? ` · ${status.lastError}` : ""
          }`
    const versionLine =
      version === undefined
        ? "Loading…"
        : version === ""
          ? "Unavailable"
          : `v${version}`

    const connection =
      settingsError !== undefined ? (
        <settingsList key="connection" title="Connection">
          <settingsRow
            id="snake-game-connection"
            title="Server unavailable"
            description={settingsError}
          >
            <button
              size="small"
              text="Retry"
              onPress={() => {
                void retry()
              }}
            />
          </settingsRow>
        </settingsList>
      ) : null

    const general = (
      <settingsList key="general" title="General">
        <settingsRow
          id="snake-game-enabled"
          title="Enabled"
          description="Start the game while sessions run. Off hides the functional settings and stops automatic starts."
        >
          <switch
            label="Enabled"
            checked={settings.enabled}
            onChange={(event) => {
              if (typeof event.checked === "boolean") {
                updateSettings((next) => {
                  next.enabled = event.checked === true
                })
              }
            }}
          />
        </settingsRow>
      </settingsList>
    )

    const functional = settings.enabled ? (
      <>
        <settingsList key="overlay" title="Overlay">
          <settingsRow
            id="snake-game-opacity"
            title="Opacity"
            description="Window opacity from 0.05 to 1.0."
          >
            <field
              label="Opacity"
              editor={editors.opacity}
              w={rowWidth}
              invalid={numericInvalid("opacity")}
            />
          </settingsRow>
        </settingsList>

        <settingsList key="game" title="Game">
          <settingsRow
            id="snake-game-speed"
            title="Speed"
            description="Milliseconds per snake step. Lower is faster."
          >
            <field
              label="Speed"
              editor={editors.tickMs}
              w={rowWidth}
              invalid={numericInvalid("tickMs")}
            />
          </settingsRow>
          <settingsRow
            id="snake-game-cell-size"
            title="Cell size"
            description="Grid cell size in pixels."
          >
            <field
              label="Cell size"
              editor={editors.cellSize}
              w={rowWidth}
              invalid={numericInvalid("cellSize")}
            />
          </settingsRow>
          <settingsRow
            id="snake-game-initial-letters"
            title="Initial letters"
            description="Letters placed when the game starts."
          >
            <field
              label="Initial letters"
              editor={editors.initialLetters}
              w={rowWidth}
              invalid={numericInvalid("initialLetters", settings.letterCount)}
            />
          </settingsRow>
          <settingsRow
            id="snake-game-letter-count"
            title="Maximum letters"
            description="Maximum letters on screen."
          >
            <field
              label="Maximum letters"
              editor={editors.letterCount}
              w={rowWidth}
              invalid={numericInvalid("letterCount")}
            />
          </settingsRow>
          <settingsRow
            id="snake-game-spawn-interval"
            title="Spawn interval"
            description="Milliseconds between new letters."
          >
            <field
              label="Spawn interval"
              editor={editors.spawnIntervalMs}
              w={120}
              invalid={numericInvalid("spawnIntervalMs")}
            />
          </settingsRow>
        </settingsList>

        <settingsList key="process" title="Process">
          <settingsRow
            id="snake-game-timeout"
            title="Watchdog timeout"
            description="Seconds before a lost stop event is corrected."
          >
            <field
              label="Watchdog timeout"
              editor={editors.timeoutSeconds}
              w={rowWidth}
              invalid={numericInvalid("timeoutSeconds")}
            />
          </settingsRow>
          <settingsRow
            id="snake-game-command"
            title="Game command"
            description="Absolute path to the game executable. Empty uses opencode-snake-game on PATH."
          >
            <field
              label="Game command"
              editor={editors.command}
              w={360}
              placeholder="automatic"
            />
          </settingsRow>
        </settingsList>

        <settingsList key="actions" title="Actions">
          <settingsRow
            id="snake-game-play"
            title={gameStatus?.running ? "Stop the game" : "Play now"}
            description="Start or stop the overlay without waiting for a session."
          >
            <button
              size="small"
              text={gameStatus?.running ? "Stop" : "Play now"}
              variant={gameStatus?.running ? "danger" : "submit"}
              disabled={busy}
              onPress={() => {
                void run(gameStatus?.running ? "stop" : "play")
              }}
            />
          </settingsRow>
        </settingsList>

        <settingsList key="debug" title="Debug">
          <settingsRow
            id="snake-game-debug"
            title="Debug logging"
            description="Write [snake-game] diagnostic lines to the log file on the server. The log never includes prompts, command output, tokens or credentials."
          >
            <switch
              label="Debug logging"
              checked={settings.debug}
              onChange={(event) => {
                if (typeof event.checked === "boolean") {
                  updateSettings((next) => {
                    next.debug = event.checked === true
                  })
                }
              }}
            />
          </settingsRow>
          <settingsRow
            id="snake-game-debug-path"
            title="Log file"
            description={
              debug === undefined
                ? "Loading…"
                : `${debug.path} · ${formatBytes(debug.bytes)}`
            }
          >
            <row gap={6}>
              <button
                size="small"
                variant="ghost"
                text="Copy"
                disabled={debug === undefined}
                onPress={copyDebugPath}
              />
              <button
                size="small"
                variant="ghost"
                text="Reveal"
                disabled={debug === undefined}
                onPress={revealDebugPath}
              />
            </row>
          </settingsRow>
          <settingsRow
            id="snake-game-debug-clear"
            title="Clear debug log"
            description="Remove the current debug log file. The next debug line creates it again."
          >
            <button
              size="small"
              variant="danger"
              text="Clear"
              onPress={() => {
                void clearDebugLog()
              }}
            />
          </settingsRow>
        </settingsList>

        <settingsList key="diagnostics" title="Diagnostics">
          <settingsRow
            id="snake-game-diagnostics"
            title="Run diagnostics"
            description="Check Python, the game executable, the display and the plugin."
          >
            <button
              size="small"
              text="Run"
              disabled={busy}
              onPress={() => {
                void diagnose()
              }}
            />
          </settingsRow>
        </settingsList>

        {diagnosticsResult !== undefined ? (
          <col key="diagnostics-results" w="full" gap={4}>
            {diagnosticsResult.checks.map((check) => (
              <row key={check.id} gap={6} align="start">
                <text
                  size={12}
                  weight="semibold"
                  color={diagnosticColor(check.status)}
                >
                  {diagnosticGlyph(check.status)}
                </text>
                <text size={12} weight="semibold">
                  {`${check.label}:`}
                </text>
                <text size={12} color="text-weak" wrap grow={1}>
                  {check.details}
                </text>
              </row>
            ))}
          </col>
        ) : null}

        <settingsList key="reset" title="Reset">
          <settingsRow
            id="snake-game-reset"
            title="Reset settings"
            description="Restore the built-in settings for both the TUI and Desktop."
          >
            <button
              size="small"
              text="Reset"
              onPress={() => {
                void resetSettings()
              }}
            />
          </settingsRow>
        </settingsList>
      </>
    ) : null

    const about = (
      <settingsList key="about" title="About">
        <settingsRow
          id="snake-game-version"
          title="Version"
          description="Installed snake game plugin version."
        >
          <text>{versionLine}</text>
        </settingsRow>
        <settingsRow
          id="snake-game-status"
          title="Status"
          description="Current game process and last error."
        >
          <text wrap>{statusLine}</text>
        </settingsRow>
      </settingsList>
    )

    return (
      <col key="snake-game-settings-page" w="full" gap={16}>
        {connection}
        {general}
        {functional}
        {about}
      </col>
    )
  }

  ctx.AddSettingsPage({
    id: "snake-game",
    title: "Snake game",
    description:
      "Settings are stored on the server and shared by the TUI and Desktop. Changes apply to the next game.",
    icon: "sliders",
    entries: SETTINGS_ENTRIES,
    render: (view, props) =>
      view.Memo(
        "snake-game-settings",
        [
          changed.Version(),
          props.target ?? "",
          editors.opacity.Version(),
          editors.tickMs.Version(),
          editors.cellSize.Version(),
          editors.initialLetters.Version(),
          editors.letterCount.Version(),
          editors.spawnIntervalMs.Version(),
          editors.timeoutSeconds.Version(),
          editors.command.Version(),
        ].join(":"),
        buildPage,
      ),
  })

  ctx.AddCommand({
    id: "settings",
    title: "Snake game settings",
    description: "Overlay opacity, speed, letters and diagnostics",
    group: "Snake game",
    run: () => {
      Layout.OpenSettings("snake-game")
    },
  })
})
