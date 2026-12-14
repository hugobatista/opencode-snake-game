import { execFile } from "node:child_process"
import { debugPath, debugSize } from "./debug"
import { findOnPath, resolveBinary, type ResolveResult } from "./game"
import type { Settings } from "./settings"
import { PLUGIN_VERSION } from "./version"

export type CheckStatus = "ok" | "warn" | "fail"

export type DiagnosticCheck = {
  id: string
  label: string
  status: CheckStatus
  details: string
}

export type Diagnostics = {
  ok: boolean
  checks: DiagnosticCheck[]
}

export type ExecResult = {
  code: number
  stdout: string
  stderr: string
}

export type DiagnosticsDeps = {
  readonly platform?: NodeJS.Platform
  readonly env?: NodeJS.ProcessEnv
  readonly resolve?: (settings: Settings) => ResolveResult
  readonly findPython?: (env: NodeJS.ProcessEnv) => string | undefined
  readonly findUv?: (env: NodeJS.ProcessEnv) => string | undefined
  readonly exec?: (command: string, args: string[]) => Promise<ExecResult>
  readonly version?: string
}

function defaultExec(command: string, args: string[]): Promise<ExecResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout: 60_000, windowsHide: true },
      (error, stdout, stderr) => {
        resolve({
          code: error === null ? 0 : 1,
          stdout,
          stderr,
        })
      },
    )
  })
}

function firstLine(value: string): string {
  return value.split(/\r?\n/).find((line) => line.trim() !== "")?.trim() ?? ""
}

function displayCheck(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): DiagnosticCheck {
  if (platform === "darwin") {
    return {
      id: "display",
      label: "Display",
      status: "ok",
      details: "macOS window server",
    }
  }
  if (platform !== "linux") {
    return {
      id: "display",
      label: "Display",
      status: "fail",
      details: `unsupported platform: ${platform}`,
    }
  }
  if ((env.DISPLAY ?? "") !== "") {
    return {
      id: "display",
      label: "Display",
      status: "ok",
      details: `X11 ${env.DISPLAY}`,
    }
  }
  if ((env.WAYLAND_DISPLAY ?? "") !== "") {
    return {
      id: "display",
      label: "Display",
      status: "warn",
      details: "Wayland only; XWayland is required for transparency",
    }
  }
  return {
    id: "display",
    label: "Display",
    status: "fail",
    details: "neither DISPLAY nor WAYLAND_DISPLAY is set",
  }
}

/**
 * Check the runtime pieces the plugin depends on. Every check is independent:
 * one failure must not hide the others. This never throws.
 */
export async function runDiagnostics(
  settings: Settings,
  deps: DiagnosticsDeps = {},
): Promise<Diagnostics> {
  const platform = deps.platform ?? process.platform
  const env = deps.env ?? process.env
  const resolve = deps.resolve ?? ((next) => resolveBinary(next, { env }))
  const findPython =
    deps.findPython ??
    ((next: NodeJS.ProcessEnv) =>
      findOnPath("python3", next) ?? findOnPath("python", next))
  const findUv =
    deps.findUv ??
    ((next: NodeJS.ProcessEnv) =>
      findOnPath("uv", next) ?? findOnPath("uvx", next))
  const exec = deps.exec ?? defaultExec
  const version = deps.version ?? PLUGIN_VERSION

  const checks: DiagnosticCheck[] = [
    {
      id: "platform",
      label: "Platform",
      status: platform === "linux" || platform === "darwin" ? "ok" : "fail",
      details:
        platform === "linux" || platform === "darwin"
          ? platform
          : `unsupported: ${platform}`,
    },
    displayCheck(platform, env),
  ]

  const python = findPython(env)
  if (python !== undefined) {
    const result = await exec(python, ["--version"])
    checks.push({
      id: "python",
      label: "Python",
      status: result.code === 0 ? "ok" : "fail",
      details:
        result.code === 0
          ? `${firstLine(result.stdout || result.stderr)} (${python})`
          : `could not run ${python}: ${firstLine(result.stderr) || "unknown error"}`,
    })
  } else {
    const uv = findUv(env)
    const result = uv === undefined ? undefined : await exec(uv, ["--version"])
    checks.push({
      id: "python",
      label: "Python",
      status: result?.code === 0 ? "ok" : "fail",
      details:
        result?.code === 0 && uv !== undefined
          ? `${firstLine(result.stdout || result.stderr)} (${uv}); Python is managed by uv`
          : "python3/python and uv were not found on PATH. Install Python 3.12 or 3.13.",
    })
  }

  const resolved = resolve(settings)
  const uv = findUv(env)
  const uvResult = uv === undefined ? undefined : await exec(uv, ["--version"])
  const needsUv =
    resolved.ok &&
    (resolved.binary.source === "wheel" || resolved.binary.source === "pypi")
  checks.push({
    id: "uv",
    label: "uv",
    status:
      uv === undefined ? (needsUv ? "fail" : "warn") : uvResult?.code === 0 ? "ok" : "fail",
    details:
      uv === undefined
        ? needsUv
          ? "uv is required to run the bundled game wheel."
          : "uv not found. The plugin cannot run its bundled game."
        : `${firstLine(uvResult?.stdout || uvResult?.stderr || "")} (${uv})`,
  })

  if (!resolved.ok) {
    checks.push({
      id: "game",
      label: "Game executable",
      status: "fail",
      details: resolved.reason,
    })
  } else {
    checks.push({
      id: "game",
      label: "Game executable",
      status: "ok",
      details: `${resolved.binary.command} (${resolved.binary.source})`,
    })
    const result = await exec(resolved.binary.command, [
      ...resolved.binary.argsPrefix,
      "--version",
    ])
    checks.push({
      id: "game-version",
      label: "Game version",
      status: result.code === 0 ? "ok" : "fail",
      details:
        result.code === 0
          ? firstLine(result.stdout || result.stderr)
          : firstLine(result.stderr) || "the game did not answer --version",
    })
  }

  checks.push({
    id: "plugin",
    label: "Plugin version",
    status: version === "" ? "fail" : "ok",
    details: `opencode-snake-game ${version}`,
  })

  checks.push({
    id: "debug",
    label: "Debug log",
    status: "ok",
    details: `${debugPath()} (${debugSize()} bytes)`,
  })

  return {
    ok: checks.every((check) => check.status !== "fail"),
    checks,
  }
}
