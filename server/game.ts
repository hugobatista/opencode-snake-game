import {
  accessSync,
  constants,
  existsSync,
  readdirSync,
} from "node:fs"
import { basename, delimiter, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Settings } from "../gui/lib/settings"
import { PLUGIN_VERSION } from "./version"

export type BinarySource = "configured" | "path" | "wheel" | "pypi"

export type GameBinary = {
  command: string
  argsPrefix: readonly string[]
  source: BinarySource
}

export type ResolveResult =
  | { ok: true; binary: GameBinary }
  | { ok: false; reason: string }

export type GameChild = {
  readonly pid?: number
  kill(signal?: NodeJS.Signals): boolean
  on(event: "error", listener: (error: Error) => void): void
  on(
    event: "exit",
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): void
}

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: { stdio: "ignore"; detached: boolean },
) => GameChild

export type ResolveDeps = {
  readonly env?: NodeJS.ProcessEnv
  /** Whether a path is an executable file. */
  readonly executable?: (path: string) => boolean
  /** Resolved uv/uvx command; `null` disables the uv fallback. */
  readonly uv?: string | null
  /** Bundled wheel path; `null` disables the wheel fallback. */
  readonly wheel?: string | null
  /** Constraints file passed to uv; `null` disables it. */
  readonly constraints?: string | null
  readonly version?: string
}

const BINARY_NAME = "opencode-snake-game"
const MODULE_DIR = dirname(fileURLToPath(import.meta.url))

function executableExists(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function pathDirectories(env: NodeJS.ProcessEnv): string[] {
  const value = env.PATH ?? ""
  const home = env.HOME ?? env.USERPROFILE ?? ""
  const extras = [
    home === "" ? "" : join(home, ".local", "bin"),
    "/usr/local/bin",
    "/opt/homebrew/bin",
  ]
  return [...value.split(delimiter), ...extras].filter(
    (entry) => entry.length > 0,
  )
}

/** Search PATH for an executable with the exact given name. */
export function findOnPath(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  executable: (path: string) => boolean = executableExists,
): string | undefined {
  for (const directory of pathDirectories(env)) {
    const candidate = join(directory, name)
    if (executable(candidate)) return candidate
  }
  return undefined
}

function resolveConfigured(
  command: string,
  env: NodeJS.ProcessEnv,
  executable: (path: string) => boolean,
): string | undefined {
  if (command.includes("/") || command.includes("\\") || command.startsWith(".")) {
    const candidate = command.startsWith("~/")
      ? join(env.HOME ?? "", command.slice(2))
      : command
    return executable(candidate) ? candidate : undefined
  }
  return findOnPath(command, env, executable)
}

/** Find the wheel shipped inside the npm package. */
function findBundledWheel(version: string): string | undefined {
  const directories = [
    join(MODULE_DIR, "python"),
    join(MODULE_DIR, "..", "dist", "python"),
  ]
  for (const directory of directories) {
    try {
      const wheels = readdirSync(directory)
        .filter((file) => file.endsWith(".whl"))
        .sort()
      const exact = wheels.find((file) => file.includes(`-${version}-`))
      if (exact !== undefined) return join(directory, exact)
      if (wheels[0] !== undefined) return join(directory, wheels[0])
    } catch {
      // The directory is absent in a source checkout.
    }
  }
  return undefined
}

function defaultConstraints(wheel: string | undefined): string | undefined {
  if (wheel === undefined) return undefined
  const path = join(dirname(wheel), "constraints.txt")
  return existsSync(path) ? path : undefined
}

function uvPrefix(
  uv: string,
  constraints: string | undefined,
): string[] {
  const runner = basename(uv) === "uvx" ? [] : ["tool", "run"]
  const constraintArgs =
    constraints === undefined ? [] : ["--constraints", constraints]
  return [...runner, "--python", "3.13", ...constraintArgs]
}

/**
 * Locate the game executable. Order: an explicit command, the
 * `opencode-snake-game` console script, then the wheel bundled with the plugin
 * through `uv tool run`, then the PyPI package through uv. A missing game is a
 * normal, reportable state; it never throws.
 */
export function resolveBinary(
  settings: Pick<Settings, "command">,
  deps: ResolveDeps = {},
): ResolveResult {
  const env = deps.env ?? process.env
  const executable = deps.executable ?? executableExists
  const version = deps.version ?? PLUGIN_VERSION
  const wheel =
    deps.wheel === null ? undefined : (deps.wheel ?? findBundledWheel(version))
  const constraints =
    deps.constraints === null
      ? undefined
      : (deps.constraints ?? defaultConstraints(wheel))
  const uv =
    deps.uv === null
      ? undefined
      : (deps.uv ?? findOnPath("uv", env) ?? findOnPath("uvx", env))

  const configured = settings.command.trim()
  if (configured !== "") {
    const command = resolveConfigured(configured, env, executable)
    if (command === undefined) {
      return {
        ok: false,
        reason: `configured command not found or not executable: ${configured}`,
      }
    }
    return {
      ok: true,
      binary: { command, argsPrefix: [], source: "configured" },
    }
  }

  const onPath = findOnPath(BINARY_NAME, env, executable)
  if (onPath !== undefined) {
    return {
      ok: true,
      binary: { command: onPath, argsPrefix: [], source: "path" },
    }
  }

  if (uv !== undefined) {
    const prefix = uvPrefix(uv, constraints)
    if (wheel !== undefined) {
      return {
        ok: true,
        binary: {
          command: uv,
          argsPrefix: [...prefix, "--from", wheel, BINARY_NAME],
          source: "wheel",
        },
      }
    }
    return {
      ok: true,
      binary: {
        command: uv,
        argsPrefix: [
          ...prefix,
          "--from",
          `opencode-snake-game==${version}`,
          BINARY_NAME,
        ],
        source: "pypi",
      },
    }
  }

  return {
    ok: false,
    reason:
      "the game and uv were not found. Install uv so the plugin can run its bundled game, run `uv tool install opencode-snake-game`, or set the command in /snake-game.",
  }
}

/** Arguments passed to the Python game. Keep in sync with `game/cli.py`. */
export function buildArgs(settings: Settings): string[] {
  return [
    "--opacity",
    String(settings.opacity),
    "--tick-ms",
    String(settings.tickMs),
    "--cell-size",
    String(settings.cellSize),
    "--initial-letters",
    String(settings.initialLetters),
    "--letter-count",
    String(settings.letterCount),
    "--spawn-interval-ms",
    String(settings.spawnIntervalMs),
    "--max-lifetime-ms",
    String(settings.timeoutSeconds * 1_000),
  ]
}

export type GameReason = "session" | "manual"

/** Signal the game's process group so a uv-launched Python child dies too. */
function signalChild(child: GameChild, signal: NodeJS.Signals): void {
  if (process.platform !== "win32" && typeof child.pid === "number") {
    try {
      process.kill(-child.pid, signal)
      return
    } catch {
      // Fall back to signalling the direct child.
    }
  }
  try {
    child.kill(signal)
  } catch {
    // The process may have exited between the check and the signal.
  }
}

export type GameManagerOptions = {
  readonly spawn: SpawnFn
  readonly resolve: (settings: Settings) => ResolveResult
  readonly log: (
    level: "debug" | "warn" | "error",
    message: string,
    details?: string,
  ) => void
  readonly onChange?: () => void
  readonly now?: () => number
  readonly killTimeoutMs?: number
}

/**
 * Owns the one game subprocess. The plugin starts it when a session begins and
 * stops it when every tracked session is idle; a manual start survives an idle
 * session and stops when the game exits or `/snake-game` stops it.
 */
export class GameManager {
  private child: GameChild | null = null
  private reason: GameReason | null = null
  private binary: GameBinary | undefined
  private error: string | null = null
  private startedAt: number | null = null
  private disposed = false

  constructor(private readonly options: GameManagerOptions) {}

  get running(): boolean {
    return this.child !== null
  }

  get currentReason(): GameReason | null {
    return this.reason
  }

  get lastBinary(): GameBinary | undefined {
    return this.binary
  }

  get lastError(): string | null {
    return this.error
  }

  get runningForMs(): number {
    const now = (this.options.now ?? Date.now)()
    return this.startedAt === null ? 0 : now - this.startedAt
  }

  start(settings: Settings, reason: GameReason): boolean {
    if (this.disposed) return false
    if (this.child !== null) return true

    const resolved = this.options.resolve(settings)
    if (!resolved.ok) {
      this.error = resolved.reason
      this.options.log("warn", "cannot start the game", resolved.reason)
      return false
    }

    let child: GameChild
    try {
      child = this.options.spawn(
        resolved.binary.command,
        [...resolved.binary.argsPrefix, ...buildArgs(settings)],
        {
          stdio: "ignore",
          detached: true,
        },
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      this.error = message
      this.options.log("error", "could not spawn the game", message)
      return false
    }

    this.child = child
    this.reason = reason
    this.binary = resolved.binary
    this.error = null
    this.startedAt = (this.options.now ?? Date.now)()
    this.options.log(
      "debug",
      "game started",
      `${resolved.binary.source} ${resolved.binary.command} (${reason})`,
    )

    child.on("error", (cause) => {
      this.error = cause.message
      this.options.log("error", "game process error", cause.message)
      this.clear(child)
    })
    child.on("exit", (code, signal) => {
      this.options.log(
        "debug",
        "game exited",
        `code=${code ?? "null"} signal=${signal ?? "null"}`,
      )
      this.clear(child)
    })

    this.options.onChange?.()
    return true
  }

  stop(): void {
    const child = this.child
    if (child === null) return
    this.clear(child)
    signalChild(child, "SIGTERM")
    const timer = setTimeout(() => {
      signalChild(child, "SIGKILL")
    }, this.options.killTimeoutMs ?? 2_000)
    ;(timer as { unref?: () => void }).unref?.()
    this.options.log("debug", "game stopped")
  }

  dispose(): void {
    this.disposed = true
    this.stop()
  }

  private clear(child: GameChild): void {
    if (this.child !== child) return
    this.child = null
    this.reason = null
    this.startedAt = null
    this.options.onChange?.()
  }
}
