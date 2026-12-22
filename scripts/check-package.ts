/**
 * Package smoke check, run after `bun run build`.
 * Verifies that every export points at a file, the GUI is a zero-build
 * Psychoscript folder and the server/TUI artefacts and bundled wheel survive.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  version?: string
  exports?: Record<string, unknown>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

function fail(message: string): never {
  console.error(`check:package FAIL ${message}`)
  process.exit(1)
}

function fileOf(entry: unknown): string | undefined {
  if (typeof entry === "string") return entry
  if (entry !== null && typeof entry === "object") {
    const record = entry as Record<string, unknown>
    for (const key of ["import", "default", "types"]) {
      const value = record[key]
      if (typeof value === "string") return value
    }
  }
  return undefined
}

for (const [name, entry] of Object.entries(pkg.exports ?? {})) {
  const file = fileOf(entry)
  if (file === undefined) fail(`export ${name} has no file`)
  if (!existsSync(join(root, file))) {
    fail(`export ${name} points at missing ${file}`)
  }
}

if (fileOf(pkg.exports?.["./gui-experimental"]) !== "./gui/plugin.toml") {
  fail('export "./gui-experimental" must point at ./gui/plugin.toml')
}
if (existsSync(join(root, "dist", "gui-experimental.cjs"))) {
  fail("legacy bundle dist/gui-experimental.cjs must not be built")
}
if (existsSync(join(root, "vite.config.ts"))) {
  fail("legacy vite.config.ts must not be present")
}
for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
  for (const name of ["vite", "vite-plugin-solid"]) {
    if (deps !== undefined && name in deps) fail(`legacy GUI dependency still present: ${name}`)
  }
}

for (const file of [
  "dist/index.js",
  "dist/index.d.ts",
  "dist/tui.js",
  "dist/tui.d.ts",
  "dist/rpc.js",
  "dist/rpc.d.ts",
  "dist/lib/contracts.d.ts",
  "dist/lib/settings.d.ts",
  "gui/plugin.toml",
  "gui/init.tsx",
  "gui/tsconfig.json",
]) {
  if (!existsSync(join(root, file))) fail(`missing ${file}`)
}

const version = pkg.version
if (version === undefined) fail("package.json has no version")
const manifest = readFileSync(join(root, "gui", "plugin.toml"), "utf8")
const manifestVersion = /^version = "([^"]+)"/m.exec(manifest)?.[1]
if (manifestVersion !== version) {
  fail(
    `gui/plugin.toml version ${String(manifestVersion)} does not match package.json ${version}`,
  )
}
const entry = /^entry = "([^"]+)"/m.exec(manifest)?.[1]
if (entry === undefined || !existsSync(join(root, "gui", entry))) {
  fail(`gui/plugin.toml entry is missing: ${String(entry)}`)
}
const entrySource = readFileSync(join(root, "gui", entry), "utf8")
if (!/module\.exports\s*=\s*plugin\.defineWindow\s*\(/.test(entrySource)) {
  fail("GUI entry must assign plugin.defineWindow(...) to module.exports")
}
if (/^\s*export\s+(?:default|\{|const|let|var|function|class)\b/m.test(entrySource)) {
  fail("GUI entry must not use ESM exports; the host reads module.exports directly")
}
if (!/^capabilities = \[[^\]]*"server-write"[^\]]*\]/m.test(manifest)) {
  fail('gui/plugin.toml must declare capabilities = ["server-write"]')
}
const contract = /^contract = "([^"]+)"/m.exec(manifest)?.[1]
if (contract === undefined || !/^\d+\.\d+$/.test(contract)) {
  fail(`gui/plugin.toml has invalid contract: ${String(contract)}`)
}

const pythonDir = join(root, "dist", "python")
const wheels = existsSync(pythonDir)
  ? readdirSync(pythonDir).filter((file) => file.endsWith(".whl"))
  : []
if (wheels.length !== 1) {
  fail(`expected one bundled wheel in dist/python, found ${wheels.length}`)
}
if (!wheels[0]?.includes(`-${version}-`)) {
  fail(`the bundled wheel ${wheels[0]} does not match version ${version}`)
}
if (statSync(join(pythonDir, wheels[0] ?? "")).size === 0) {
  fail("the bundled wheel is empty")
}
if (!existsSync(join(pythonDir, "constraints.txt"))) {
  fail("missing dist/python/constraints.txt")
}

function guiScripts(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...guiScripts(path))
    else if (/\.(?:ts|tsx|js|jsx)$/.test(name)) out.push(path)
  }
  return out
}

for (const file of guiScripts(join(root, "gui"))) {
  const source = readFileSync(file, "utf8")
  if (/\bserver\s*:\s*["']\*["']|\ballServers\s*:\s*true\b/.test(source)) {
    fail(
      `GUI must not subscribe to or request every server (server: "*" / allServers) in ${file.slice(root.length + 1)}; omit the filter (a server-delivered plugin is pinned to its origin) and filter event.serverId`,
    )
  }
}

console.log(
  `check:package ok · ${Object.keys(pkg.exports ?? {}).length} exports · version ${version} · contract ${contract} · gui/plugin.toml · wheel ${wheels[0]}`,
)
