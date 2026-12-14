// Build the npm entrypoints into a staging directory, then swap it into
// `dist` in one rename. The running plugin service watches `dist`; deleting it
// in place would make it observe missing entrypoints for the whole build.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..")
const dist = join(root, "dist")
const staging = join(root, ".dist-build")
const previous = join(root, ".dist-old")
const tsOnly = process.argv.includes("--ts-only")

if (!existsSync(dist) && existsSync(previous)) renameSync(previous, dist)

rmSync(staging, { recursive: true, force: true })

const result = await Bun.build({
  entrypoints: ["src/index.ts", "src/tui.ts", "src/rpc.ts"],
  outdir: staging,
  target: "bun",
  format: "esm",
  sourcemap: "external",
  // The plugin SDK, the TUI runtime and the GUI runtime are host-provided.
  external: [
    "@opencode/plugin",
    "@opencode/plugin/rpc",
    "@opencode/plugin/tui",
    "@opencode/plugin/tui/context",
    "@opencode/plugin/gui",
    "@opencode/theme",
    "@opentui/core",
    "@opentui/solid",
    "solid-js",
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

// Vite reads vite.config.ts, compiles the Solid JSX, and writes the single
// gui-experimental.cjs bundle into staging. The preset keeps the host modules
// external and does not empty the directory, so the Bun outputs survive.
const vite = join(root, "node_modules", "vite", "bin", "vite.js")
const gui = Bun.spawnSync([process.execPath, vite, "build"], {
  cwd: root,
  stdio: ["ignore", "inherit", "inherit"],
  env: { ...process.env, OPENCODE_SNAKE_GAME_DIST: staging },
})
if (gui.exitCode !== 0) {
  console.error("vite build failed")
  process.exit(1)
}

if (!tsOnly) {
  const pythonDir = join(staging, "python")
  mkdirSync(pythonDir, { recursive: true })
  const game = join(root, "game")

  function runUv(args: string[]): void {
    let result
    try {
      result = Bun.spawnSync(["uv", ...args], {
        cwd: game,
        stdio: ["ignore", "inherit", "inherit"],
      })
    } catch (error) {
      console.error(
        `uv is required to build the game wheel: ${error instanceof Error ? error.message : String(error)}`,
      )
      process.exit(1)
    }
    if (result.exitCode !== 0) {
      console.error(`uv ${args.join(" ")} failed`)
      process.exit(1)
    }
  }

  runUv(["build", "--wheel", "--out-dir", pythonDir])
  runUv([
    "export",
    "--frozen",
    "--no-dev",
    "--no-emit-project",
    "--no-hashes",
    "--no-annotate",
    "--no-header",
    "--output-file",
    join(pythonDir, "constraints.txt"),
  ])

  const wheels = readdirSync(pythonDir).filter((file) => file.endsWith(".whl"))
  if (wheels.length !== 1) {
    console.error(`expected one wheel in ${pythonDir}, found ${wheels.length}`)
    process.exit(1)
  }
  if (!existsSync(join(pythonDir, "constraints.txt"))) {
    console.error("the Python constraints file was not written")
    process.exit(1)
  }
  // uv writes a `.gitignore` containing `*` into the output directory; npm
  // packlist honours it and would silently drop the wheel from the tarball.
  rmSync(join(pythonDir, ".gitignore"), { force: true })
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

console.log(
  tsOnly
    ? "built dist/index.js + dist/tui.js + dist/rpc.js + dist/gui-experimental.cjs + declarations"
    : "built dist/index.js + dist/tui.js + dist/rpc.js + dist/gui-experimental.cjs + dist/python + declarations",
)
