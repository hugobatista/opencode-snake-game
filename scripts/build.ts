// Build the npm entrypoints into a staging directory, then swap it into
// `dist` in one rename. The running plugin service watches `dist`; deleting it
// in place would make it observe missing entrypoints for the whole build.
import { existsSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const dist = join(root, "dist")
const staging = join(root, ".dist-build")
const previous = join(root, ".dist-old")

if (!existsSync(dist) && existsSync(previous)) renameSync(previous, dist)

rmSync(staging, { recursive: true, force: true })

const result = await Bun.build({
  entrypoints: ["src/index.ts", "src/tui.ts"],
  outdir: staging,
  target: "bun",
  format: "esm",
  sourcemap: "external",
  // The plugin SDK and the TUI runtime are host-provided.
  external: [
    "@opencode/plugin",
    "@opencode/plugin/rpc",
    "@opencode/plugin/tui",
    "@opencode/plugin/tui/context",
  ],
})

for (const log of result.logs) {
  if (log.level === "error") console.error(log.message)
}
if (!result.success) {
  console.error("bun build failed")
  process.exit(1)
}

// Run the TypeScript entry directly: `tsc` on PATH depends on node_modules/.bin
// and resolves to a .cmd shim on Windows, which spawn cannot execute.
const tsc = join(root, "node_modules", "typescript", "lib", "tsc.js")
const proc = Bun.spawnSync(
  [process.execPath, tsc, "-p", "tsconfig.build.json", "--outDir", staging],
  { cwd: root, stdio: ["ignore", "inherit", "inherit"] },
)
if (proc.exitCode !== 0) {
  console.error("tsc declarations failed")
  process.exit(1)
}

rmSync(previous, { recursive: true, force: true })
try {
  if (existsSync(dist)) renameSync(dist, previous)
  renameSync(staging, dist)
} catch (error) {
  if (!existsSync(dist) && existsSync(previous)) renameSync(previous, dist)
  console.error(
    `could not replace dist: ${error instanceof Error ? error.message : String(error)}`,
  )
  process.exit(1)
}
rmSync(previous, { recursive: true, force: true })

console.log("built dist/index.js + dist/tui.js + declarations")
