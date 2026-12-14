import { Show, For, createSignal, onCleanup, type Accessor } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { createDebugClient, type DebugInfo } from "./debug-client"
import { DebugSection } from "./debug-section"
import { PLUGIN_VERSION } from "./version"
import { SnakeGameRpc, type StatusResponse } from "./rpc"
import type { Diagnostics } from "./diagnostics"
import type { Settings } from "./settings"

export type SnakeGameSettingsPageProps = {
  readonly settings: Accessor<Settings>
  readonly save: (next: Settings) => void
  readonly reset: () => void
  readonly refresh: () => void
  readonly error: Accessor<string | undefined>
}

function icon(status: "ok" | "warn" | "fail"): string {
  return status === "ok" ? "✓" : status === "warn" ? "!" : "✗"
}

/** Settings → Snake game. The TUI edits the same shared server settings. */
export function SnakeGameSettingsPage(props: SnakeGameSettingsPageProps) {
  const plugin = usePlugin()
  const ui = plugin.ui
  const debug = createDebugClient(() => plugin.client)
  const [debugInfo, setDebugInfo] = createSignal<DebugInfo>()
  const [status, setStatus] = createSignal<StatusResponse>()
  const [diagnostics, setDiagnostics] = createSignal<Diagnostics>()
  const [busy, setBusy] = createSignal(false)

  void debug.info().then(setDebugInfo)

  function rpc() {
    return plugin.client.rpc(SnakeGameRpc)
  }

  function showError(description: string, cause?: unknown): void {
    plugin.toast.show({
      title: "Snake game",
      description:
        cause === undefined
          ? description
          : `${description}: ${cause instanceof Error ? cause.message : String(cause)}`,
      variant: "error",
    })
  }

  function update(mutate: (next: Settings) => void): void {
    const next = { ...props.settings() }
    mutate(next)
    props.save(next)
  }

  async function refreshStatus(): Promise<void> {
    try {
      setStatus((await rpc().status({})) as StatusResponse)
    } catch {
      // The Connection section already reports an unreachable server.
    }
  }

  // The process can exit on its own (ESC, game over, crash). Listen to the
  // server's status event so the Play/Stop button flips without a reload.
  let stopStatus: (() => void) | undefined
  try {
    stopStatus = rpc().events.on("statusChanged", (event) => {
      setStatus(event.data as StatusResponse)
    })
  } catch {
    // The page still works with the explicit refresh after Play/Stop.
  }
  onCleanup(() => stopStatus?.())

  void refreshStatus()

  async function run(action: "play" | "stop"): Promise<void> {
    setBusy(true)
    try {
      setStatus((await rpc()[action]({})) as StatusResponse)
    } catch (cause) {
      showError(action === "play" ? "Could not start the game" : "Could not stop the game", cause)
    } finally {
      setBusy(false)
    }
  }

  async function diagnose(): Promise<void> {
    setBusy(true)
    try {
      setDiagnostics((await rpc().diagnose({})) as Diagnostics)
    } catch (cause) {
      showError("Could not run diagnostics", cause)
    } finally {
      setBusy(false)
    }
  }

  async function reset(): Promise<void> {
    const confirmed = await plugin.dialogs.confirm({
      title: "Reset settings?",
      description: "Restore the built-in snake game settings. No game data is stored.",
      confirm: "Reset",
      danger: true,
    })
    if (confirmed) props.reset()
  }

  function numeric(value: number, min: number, max: number, integer = true) {
    return {
      value: String(value),
      invalid: !(Number.isInteger(value) || !integer) || value < min || value > max,
    }
  }

  return (
    <ui.SettingsLayout
      title="Snake game"
      description="Settings are stored on the server and shared by the TUI and Desktop. Changes apply to the next game."
    >
      <ConnectionSection error={props.error} refresh={props.refresh} />
      <ui.SettingsSection title="General">
        <ui.SettingsRow
          id="snake-game-enabled"
          title="Enabled"
          description="Start the game while sessions run. Off hides the functional settings and stops automatic starts."
        >
          <ui.Switch
            label="Enabled"
            hideLabel
            checked={props.settings().enabled}
            onChange={(enabled) => update((next) => (next.enabled = enabled))}
          />
        </ui.SettingsRow>
      </ui.SettingsSection>

      <Show when={props.settings().enabled}>
        <ui.SettingsSection title="Overlay">
          <ui.SettingsRow
            id="snake-game-opacity"
            title="Opacity"
            description="Window opacity from 0.05 to 1.0."
          >
            <div style={{ width: "100px" }}>
              <ui.TextInput
                label="Opacity"
                {...numeric(props.settings().opacity, 0.05, 1)}
                onInput={(value) => {
                  const parsed = Number(value)
                  if (Number.isFinite(parsed) && parsed >= 0.05 && parsed <= 1) {
                    update((next) => (next.opacity = parsed))
                  }
                }}
              />
            </div>
          </ui.SettingsRow>
        </ui.SettingsSection>

        <ui.SettingsSection title="Game">
          <ui.SettingsRow
            id="snake-game-speed"
            title="Speed"
            description="Milliseconds per snake step. Lower is faster."
          >
            <div style={{ width: "100px" }}>
              <ui.TextInput
                label="Speed"
                {...numeric(props.settings().tickMs, 20, 2_000)}
                onInput={(value) => {
                  const parsed = Number(value)
                  if (Number.isInteger(parsed) && parsed >= 20 && parsed <= 2_000) {
                    update((next) => (next.tickMs = parsed))
                  }
                }}
              />
            </div>
          </ui.SettingsRow>
          <ui.SettingsRow
            id="snake-game-cell-size"
            title="Cell size"
            description="Grid cell size in pixels."
          >
            <div style={{ width: "100px" }}>
              <ui.TextInput
                label="Cell size"
                {...numeric(props.settings().cellSize, 8, 128)}
                onInput={(value) => {
                  const parsed = Number(value)
                  if (Number.isInteger(parsed) && parsed >= 8 && parsed <= 128) {
                    update((next) => (next.cellSize = parsed))
                  }
                }}
              />
            </div>
          </ui.SettingsRow>
          <ui.SettingsRow
            id="snake-game-initial-letters"
            title="Initial letters"
            description="Letters placed when the game starts."
          >
            <div style={{ width: "100px" }}>
              <ui.TextInput
                label="Initial letters"
                {...numeric(
                  props.settings().initialLetters,
                  0,
                  props.settings().letterCount,
                )}
                onInput={(value) => {
                  const parsed = Number(value)
                  if (
                    Number.isInteger(parsed) &&
                    parsed >= 0 &&
                    parsed <= props.settings().letterCount
                  ) {
                    update((next) => (next.initialLetters = parsed))
                  }
                }}
              />
            </div>
          </ui.SettingsRow>
          <ui.SettingsRow
            id="snake-game-letter-count"
            title="Maximum letters"
            description="Maximum letters on screen."
          >
            <div style={{ width: "100px" }}>
              <ui.TextInput
                label="Maximum letters"
                {...numeric(props.settings().letterCount, 1, 500)}
                onInput={(value) => {
                  const parsed = Number(value)
                  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 500) {
                    update((next) => {
                      next.letterCount = parsed
                      next.initialLetters = Math.min(next.initialLetters, parsed)
                    })
                  }
                }}
              />
            </div>
          </ui.SettingsRow>
          <ui.SettingsRow
            id="snake-game-spawn-interval"
            title="Spawn interval"
            description="Milliseconds between new letters."
          >
            <div style={{ width: "120px" }}>
              <ui.TextInput
                label="Spawn interval"
                {...numeric(props.settings().spawnIntervalMs, 250, 60_000)}
                onInput={(value) => {
                  const parsed = Number(value)
                  if (
                    Number.isInteger(parsed) &&
                    parsed >= 250 &&
                    parsed <= 60_000
                  ) {
                    update((next) => (next.spawnIntervalMs = parsed))
                  }
                }}
              />
            </div>
          </ui.SettingsRow>
        </ui.SettingsSection>

        <ui.SettingsSection title="Process">
          <ui.SettingsRow
            id="snake-game-timeout"
            title="Watchdog timeout"
            description="Seconds before a lost stop event is corrected."
          >
            <div style={{ width: "100px" }}>
              <ui.TextInput
                label="Watchdog timeout"
                {...numeric(props.settings().timeoutSeconds, 5, 3_600)}
                onInput={(value) => {
                  const parsed = Number(value)
                  if (
                    Number.isInteger(parsed) &&
                    parsed >= 5 &&
                    parsed <= 3_600
                  ) {
                    update((next) => (next.timeoutSeconds = parsed))
                  }
                }}
              />
            </div>
          </ui.SettingsRow>
          <ui.SettingsRow
            id="snake-game-command"
            title="Game command"
            description="Absolute path to the game executable. Empty uses opencode-snake-game on PATH."
          >
            <div style={{ width: "360px", "max-width": "100%" }}>
              <ui.TextInput
                label="Game command"
                value={props.settings().command}
                placeholder="automatic"
                onInput={(value) =>
                  update((next) => (next.command = value.trim()))
                }
              />
            </div>
          </ui.SettingsRow>
        </ui.SettingsSection>

        <ui.SettingsSection title="Actions">
          <ui.SettingsRow
            id="snake-game-play"
            title={status()?.running ? "Stop the game" : "Play now"}
            description="Start or stop the overlay without waiting for a session."
          >
            <ui.Button
              size="small"
              variant={status()?.running ? "danger" : "submit"}
              disabled={busy()}
              onClick={() => void run(status()?.running ? "stop" : "play")}
            >
              {status()?.running ? "Stop" : "Play now"}
            </ui.Button>
          </ui.SettingsRow>
        </ui.SettingsSection>

        <DebugSection
          debug={() => props.settings().debug}
          onToggle={(enabled) => update((next) => (next.debug = enabled))}
          info={debugInfo}
          onClear={async () => {
            await debug.clear()
            setDebugInfo(await debug.info())
          }}
        />

        <ui.SettingsSection title="Diagnostics">
          <ui.SettingsRow
            id="snake-game-diagnostics"
            title="Run diagnostics"
            description="Check Python, the game executable, the display and the plugin."
          >
            <ui.Button size="small" disabled={busy()} onClick={() => void diagnose()}>
              Run
            </ui.Button>
          </ui.SettingsRow>
          <Show when={diagnostics()}>
            {(result) => (
              <div style={{ display: "grid", gap: "4px", "font-size": "12px" }}>
                <For each={result().checks}>
                  {(check) => (
                    <div>
                      <strong>{`${icon(check.status)} ${check.label}:`}</strong>{" "}
                      <span>{check.details}</span>
                    </div>
                  )}
                </For>
              </div>
            )}
          </Show>
        </ui.SettingsSection>

        <ui.SettingsSection title="Reset">
          <ui.SettingsRow
            id="snake-game-reset"
            title="Reset settings"
            description="Restore the built-in settings for both the TUI and Desktop."
          >
            <ui.Button size="small" onClick={() => void reset()}>
              Reset
            </ui.Button>
          </ui.SettingsRow>
        </ui.SettingsSection>
      </Show>

      <ui.SettingsSection title="About">
        <ui.SettingsRow
          id="snake-game-version"
          title="Version"
          description="Installed snake game plugin version."
        >
          <span>{`v${PLUGIN_VERSION}`}</span>
        </ui.SettingsRow>
        <ui.SettingsRow
          id="snake-game-status"
          title="Status"
          description="Current game process and last error."
        >
          <span>
            {status()?.running
              ? `running: ${status()?.command ?? "unknown"}`
              : "stopped"}
            {status()?.lastError ? ` · ${status()?.lastError}` : ""}
          </span>
        </ui.SettingsRow>
      </ui.SettingsSection>
    </ui.SettingsLayout>
  )
}

function ConnectionSection(props: {
  readonly error: Accessor<string | undefined>
  readonly refresh: () => void
}) {
  const ui = usePlugin().ui
  return (
    <Show when={props.error()}>
      {(message) => (
        <ui.SettingsSection title="Connection">
          <ui.SettingsRow title="Server unavailable" description={message()}>
            <ui.Button size="small" onClick={props.refresh}>
              Retry
            </ui.Button>
          </ui.SettingsRow>
        </ui.SettingsSection>
      )}
    </Show>
  )
}
