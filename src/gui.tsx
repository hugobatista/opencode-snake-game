import { Command, Plugin, SettingsPage } from "@opencode/plugin/gui"
import { createSignal } from "solid-js"
import { createSettingsSync } from "./settings-client"
import { sanitizeSettings, type Settings } from "./settings"
import { SnakeGameSettingsPage } from "./settings-page"

const SAVE_DEBOUNCE_MS = 200

export default Plugin.define({
  setup(ctx) {
    // The server is the single source of truth; both this window and the TUI
    // edit the same settings object through the RPC.
    const [settings, setSettings] = createSignal<Settings>(
      sanitizeSettings(undefined),
    )
    const [error, setError] = createSignal<string>()

    let saveTimer: ReturnType<typeof setTimeout> | undefined
    let saveInFlight = 0
    let saveChain: Promise<void> = Promise.resolve()
    let resetting = false
    let skippedSettingsEvent = false

    const sync = createSettingsSync({
      client: () => ctx.client,
      set: (next) => {
        setSettings(next)
        setError(undefined)
      },
      canApply: () => saveTimer === undefined && saveInFlight === 0,
      acceptEvent: (incoming) => {
        if (JSON.stringify(incoming) === JSON.stringify(settings())) {
          return false
        }
        if (saveTimer !== undefined || saveInFlight > 0) {
          skippedSettingsEvent = true
          return false
        }
        return true
      },
      onLoadError: (message) => setError(message),
      onSaveError: (message) => {
        setError(message)
        ctx.toast.show({
          title: "Snake game settings",
          description:
            "Could not save the shared settings. Showing the server's values.",
          variant: "error",
        })
      },
    })

    sync.connect()

    // Text fields save after a short debounce so a burst of keystrokes does not
    // hit the server for every character. The local signal updates first, so
    // the settings page reacts immediately.
    function saveSettings(next: Settings): void {
      const value = sanitizeSettings(next)
      setSettings(value)
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        saveTimer = undefined
        saveInFlight += 1
        saveChain = saveChain
          .then(() => sync.save(value))
          .finally(() => {
            saveInFlight -= 1
            if (
              saveInFlight === 0 &&
              saveTimer === undefined &&
              skippedSettingsEvent
            ) {
              skippedSettingsEvent = false
              void sync.refresh()
            }
          })
      }, SAVE_DEBOUNCE_MS)
    }

    function resetSettings(): void {
      if (resetting) return
      clearTimeout(saveTimer)
      saveTimer = undefined
      resetting = true
      setSettings(sanitizeSettings(undefined))
      saveChain = saveChain
        .then(() => sync.reset())
        .finally(() => {
          resetting = false
          if (
            saveInFlight === 0 &&
            saveTimer === undefined &&
            skippedSettingsEvent
          ) {
            skippedSettingsEvent = false
            void sync.refresh()
          }
        })
    }

    ctx.add(SettingsPage, {
      id: "snake-game",
      icon: "sliders",
      get title() {
        return "Snake game"
      },
      get entries() {
        return [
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
      },
      render: () => (
        <SnakeGameSettingsPage
          settings={settings}
          save={saveSettings}
          reset={resetSettings}
          refresh={() => void sync.refresh(true)}
          error={error}
        />
      ),
    })

    ctx.add(Command, () => ({
      id: "settings",
      title: "Snake game settings",
      description: "Overlay opacity, speed, letters and diagnostics",
      group: "Snake game",
      run: () => ctx.layout.settings("snake-game"),
    }))

    return () => {
      sync.stop()
      clearTimeout(saveTimer)
    }
  },
})
