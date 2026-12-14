/**
 * Add the bundled platform packages to `optionalDependencies` right before
 * publishing. The repository manifest deliberately omits them so a normal
 * `bun install` does not try to fetch packages that only exist at release time.
 *
 * `--check` validates the platform manifests without touching package.json.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { PLATFORM_TARGETS } from "../src/platforms"

const root = join(import.meta.dir, "..")
const packagePath = join(root, "package.json")
const check = process.argv.includes("--check")

type PackageJson = {
  version?: string
  optionalDependencies?: Record<string, string>
}

const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as PackageJson
const version = pkg.version
if (version === undefined || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`prepare-publish FAIL invalid root version: ${String(version)}`)
  process.exit(1)
}

function fail(message: string): never {
  console.error(`prepare-publish FAIL ${message}`)
  process.exit(1)
}

for (const target of PLATFORM_TARGETS) {
  const path = join(root, "packages", target.name, "package.json")
  if (!existsSync(path)) fail(`missing ${path}`)
  const platform = JSON.parse(readFileSync(path, "utf8")) as {
    name?: string
    version?: string
    bin?: Record<string, string>
  }
  if (platform.name !== target.packageName) {
    fail(`${path} has name ${String(platform.name)}`)
  }
  if (platform.version !== version) {
    fail(`${path} has version ${String(platform.version)}, expected ${version}`)
  }
  if (platform.bin?.["opencode-snake-game"] !== "bin/opencode-snake-game") {
    fail(`${path} does not expose bin/opencode-snake-game`)
  }
}

if (check) {
  console.log(`prepare-publish ok · ${PLATFORM_TARGETS.length} platforms`)
  process.exit(0)
}

pkg.optionalDependencies = Object.fromEntries(
  PLATFORM_TARGETS.map((target) => [target.packageName, version]),
)
writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`)
console.log(
  `prepare-publish wrote ${PLATFORM_TARGETS.length} optional dependencies at ${version}`,
)
