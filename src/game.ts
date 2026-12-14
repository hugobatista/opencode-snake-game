import { accessSync, constants } from "node:fs"
import { createRequire } from "node:module"
import { delimiter, dirname, join } from "node:path"
import { platformTarget } from "./platforms"
import type { Settings } from "./settings"

export type BinarySource = "configured" | "bundled" | "path"

export type GameBinary = {
  command: string
  source: BinarySource
}

export type ResolveResult =
  | { ok: true; binary: GameBinary }
  | { ok: false; reason: string }

export type GameChild = {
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
  readonly platform?: NodeJS.Platform
  readonly arch?: string
  readonly env?: NodeJS.ProcessEnv
  /** Resolve a package name to its package.json, or undefined when absent. */
  readonly resolvePackage?: (name: string) => string | undefined
  /** Whether a path is an executable file. */
  readonly executable?: (path: string) => boolean
}

const BINARY_NAME = "opencode-snake-game"

export function platformPackage(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string | undefined {
  return platformTarget(platform, arch)?.packageName
}

function executableExists(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function defaultResolvePackage(name: string): string | undefined {
  try {
    const require = createRequire(import.meta.url)
    return require.resolve(`${name}/package.json`)
  } catch {
    return undefined
  }
}

function pathDirectories(env: NodeJS.ProcessEnv): string[] {
  const value = env.PATH ?? ""
  return value.split(delimiter).filter((entry) => entry.length > 0)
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

/**
 * Locate the game binary. Order: an explicit command, the bundled platform
 * package, then `opencode-snake-game` on PATH (the PyPI install). A missing
 * binary is a normal, reportable state; it never throws.
 */
export function resolveBinary(
  settings: Pick<Settings, "command">,
  deps: ResolveDeps = {},
): ResolveResult {
  const platform = deps.platform ?? process.platform
  const arch = deps.arch ?? process.arch
  const env = deps.env ?? process.env
  const executable = deps.executable ?? executableExists
  const resolvePackage = deps.resolvePackage ?? defaultResolvePackage

  const configured = settings.command.trim()
  if (configured !== "") {
    const command = resolveConfigured(configured, env, executable)
    if (command === undefined) {
      return {
        ok: false,
        reason: `configured command not found or not executable: ${configured}`,
      }
    }
    return { ok: true, binary: { command, source: "configured" } }
  }

  const packageName = platformPackage(platform, arch)
  if (packageName !== undefined) {
    const manifest = resolvePackage(packageName)
    if (manifest !== undefined) {
      const command = join(dirname(manifest), "bin", BINARY_NAME)
      if (executable(command)) {
        return { ok: true, binary: { command, source: "bundled" } }
      }
    }
  }

  const onPath = findOnPath(BINARY_NAME, env, executable)
  if (onPath !== undefined) {
    return { ok: true, binary: { command: onPath, source: "path" } }
  }

  return {
    ok: false,
    reason:
      "the game binary was not found. Install the plugin package again or set the command in /snake-game.",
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
      child = this.options.spawn(resolved.binary.command, buildArgs(settings), {
        stdio: "ignore",
        detached: false,
      })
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
    try {
      child.kill("SIGTERM")
    } catch {
      // The process may have exited between the check and the signal.
    }
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL")
      } catch {
        // Already gone.
      }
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
