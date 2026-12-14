/**
 * Keep one version across the npm package, the platform packages, the Python
 * project and the Python `__version__` constant. The release workflow runs
 * `bun run sync:versions --check` and fails when they disagree.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const check = process.argv.includes("--check")

type PackageJson = {
  version?: string
}

function fail(message: string): never {
  console.error(`sync-versions FAIL ${message}`)
  process.exit(1)
}

const rootPkg = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
) as PackageJson
const version = rootPkg.version
if (version === undefined || !/^\d+\.\d+\.\d+$/.test(version)) {
  fail(`invalid root version: ${String(version)}`)
}

const packageDirs = readdirSync(join(root, "packages"), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

if (check) {
  for (const name of packageDirs) {
    const path = join(root, "packages", name, "package.json")
    const pkg = JSON.parse(readFileSync(path, "utf8")) as PackageJson
    if (pkg.version !== version) {
      fail(`${path} has ${String(pkg.version)}, expected ${version}`)
    }
  }
  const pyproject = readFileSync(join(root, "game", "pyproject.toml"), "utf8")
  const projectVersion = /^version = "([^"]+)"/m.exec(pyproject)?.[1]
  if (projectVersion !== version) {
    fail(`game/pyproject.toml has ${String(projectVersion)}, expected ${version}`)
  }
  const init = readFileSync(
    join(root, "game", "src", "opencode_snake_game", "__init__.py"),
    "utf8",
  )
  const constant = /__version__ = "([^"]+)"/.exec(init)?.[1]
  if (constant !== version) {
    fail(
      `game/src/opencode_snake_game/__init__.py has ${String(constant)}, expected ${version}`,
    )
  }
  console.log(`sync-versions ok · ${version}`)
  process.exit(0)
}

for (const name of packageDirs) {
  const path = join(root, "packages", name, "package.json")
  const pkg = JSON.parse(readFileSync(path, "utf8")) as PackageJson
  pkg.version = version
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`)
}

const pyprojectPath = join(root, "game", "pyproject.toml")
const pyproject = readFileSync(pyprojectPath, "utf8")
writeFileSync(
  pyprojectPath,
  pyproject.replace(/^version = "[^"]+"/m, `version = "${version}"`),
)

const initPath = join(
  root,
  "game",
  "src",
  "opencode_snake_game",
  "__init__.py",
)
const init = readFileSync(initPath, "utf8")
writeFileSync(
  initPath,
  init.replace(/__version__ = "[^"]+"/, `__version__ = "${version}"`),
)

console.log(`sync-versions wrote ${version}`)
