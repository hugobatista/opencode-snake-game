/**
 * Keep the npm package, the Python project and the Python `__version__`
 * constant on the same version. The release workflow runs
 * `bun run sync:versions --check` and fails when they disagree.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const check = process.argv.includes("--check")

function fail(message: string): never {
  console.error(`sync-versions FAIL ${message}`)
  process.exit(1)
}

const rootPkg = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
) as { version?: string }
const version = rootPkg.version
if (version === undefined || !/^\d+\.\d+\.\d+$/.test(version)) {
  fail(`invalid root version: ${String(version)}`)
}

const pyprojectPath = join(root, "game", "pyproject.toml")
const initPath = join(root, "game", "src", "opencode_snake_game", "__init__.py")
const manifestPath = join(root, "gui", "plugin.toml")

if (check) {
  const pyproject = readFileSync(pyprojectPath, "utf8")
  const projectVersion = /^version = "([^"]+)"/m.exec(pyproject)?.[1]
  if (projectVersion !== version) {
    fail(`game/pyproject.toml has ${String(projectVersion)}, expected ${version}`)
  }
  const init = readFileSync(initPath, "utf8")
  const constant = /__version__ = "([^"]+)"/.exec(init)?.[1]
  if (constant !== version) {
    fail(
      `game/src/opencode_snake_game/__init__.py has ${String(constant)}, expected ${version}`,
    )
  }
  const manifest = readFileSync(manifestPath, "utf8")
  const manifestVersion = /^version = "([^"]+)"/m.exec(manifest)?.[1]
  if (manifestVersion !== version) {
    fail(`gui/plugin.toml has ${String(manifestVersion)}, expected ${version}`)
  }
  console.log(`sync-versions ok · ${version}`)
  process.exit(0)
}

const pyproject = readFileSync(pyprojectPath, "utf8")
writeFileSync(
  pyprojectPath,
  pyproject.replace(/^version = "[^"]+"/m, `version = "${version}"`),
)

const init = readFileSync(initPath, "utf8")
writeFileSync(
  initPath,
  init.replace(/__version__ = "[^"]+"/, `__version__ = "${version}"`),
)

const manifest = readFileSync(manifestPath, "utf8")
writeFileSync(
  manifestPath,
  manifest.replace(/^version = "[^"]+"/m, `version = "${version}"`),
)

console.log(`sync-versions wrote ${version}`)
