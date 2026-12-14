/**
 * The bundled game platforms. Keep in sync with `packages/<name>/package.json`
 * and the binary build matrix.
 */
export type PlatformTarget = {
  /** Directory under `packages/`. */
  readonly name: string
  /** npm package that carries the binary. */
  readonly packageName: string
  readonly platform: NodeJS.Platform
  readonly arch: string
}

export const PLATFORM_TARGETS: readonly PlatformTarget[] = [
  {
    name: "linux-x64",
    packageName: "opencode-snake-game-linux-x64",
    platform: "linux",
    arch: "x64",
  },
  {
    name: "darwin-arm64",
    packageName: "opencode-snake-game-darwin-arm64",
    platform: "darwin",
    arch: "arm64",
  },
  {
    name: "darwin-x64",
    packageName: "opencode-snake-game-darwin-x64",
    platform: "darwin",
    arch: "x64",
  },
]

export function platformTarget(
  platform: NodeJS.Platform,
  arch: string,
): PlatformTarget | undefined {
  return PLATFORM_TARGETS.find(
    (target) => target.platform === platform && target.arch === arch,
  )
}
