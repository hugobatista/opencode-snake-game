/**
 * Package smoke check, run after `bun run build`.
 * Verifies that every export points at a file that exists.
 */
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  exports?: Record<string, unknown>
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

for (const file of [
  "dist/index.js",
  "dist/index.d.ts",
  "dist/tui.js",
  "dist/tui.d.ts",
]) {
  if (!existsSync(join(root, file))) fail(`missing ${file}`)
}

console.log(
  `check:package ok · ${Object.keys(pkg.exports ?? {}).length} exports`,
)
