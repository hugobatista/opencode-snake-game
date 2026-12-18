// Build the npm entrypoints into a staging directory, then swap it into
// `dist` in one rename. The running plugin service watches `dist`; deleting it
// in place would make it observe missing entrypoints for the whole build.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join, relative } from "node:path"

const root = join(import.meta.dir, "..")
const dist = join(root, "dist")
const staging = join(root, ".dist-build")
const previous = join(root, ".dist-old")
const tsOnly = process.argv.includes("--ts-only")

if (!existsSync(dist) && existsSync(previous)) renameSync(previous, dist)

rmSync(staging, { recursive: true, force: true })

const entries = [
  { entrypoint: "server/index.ts", name: "index.js" },
  { entrypoint: "tui/index.ts", name: "tui.js" },
  { entrypoint: "server/rpc.ts", name: "rpc.js" },
] as const

for (const entry of entries) {
  const result = await Bun.build({
    entrypoints: [entry.entrypoint],
    outdir: staging,
    target: "bun",
    format: "esm",
    sourcemap: "external",
    naming: { entry: entry.name, chunk: "chunk-[hash].[ext]" },
    // The plugin SDK and the TUI runtime are host-provided.
    external: [
      "@opencode/plugin",
      "@opencode/plugin/rpc",
      "@opencode/plugin/tui",
      "@opencode/plugin/tui/context",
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
    console.error(`bun build failed for ${entry.entrypoint}`)
    process.exit(1)
  }
}

// Declarations are compiled from server/, tui/ and gui/lib/. The public files
// are flattened back to dist/index.d.ts, dist/tui.d.ts and dist/rpc.d.ts while
// shared pure declarations live in dist/lib/ so published types resolve.
const dtsStaging = join(staging, ".dts")
const tsc = join(root, "node_modules", "typescript", "lib", "tsc.js")
const proc = Bun.spawnSync(
  [process.execPath, tsc, "-p", "tsconfig.build.json", "--outDir", dtsStaging],
  { cwd: root, stdio: ["ignore", "inherit", "inherit"] },
)
if (proc.exitCode !== 0) {
  console.error("tsc declarations failed")
  process.exit(1)
}

function declarationFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...declarationFiles(full))
    else if (entry.isFile() && entry.name.endsWith(".d.ts")) files.push(full)
  }
  return files
}

function copyDeclaration(source: string, target: string, rewriteShared: boolean): void {
  mkdirSync(join(target, ".."), { recursive: true })
  let text = readFileSync(source, "utf8")
  if (rewriteShared) {
    text = text.replace(
      /(["'])(?:\.\.\/)+gui\/lib\/([^"']+)\1/g,
      "$1./lib/$2$1",
    )
  }
  writeFileSync(target, text)
}

const dtsServer = join(dtsStaging, "server")
for (const file of declarationFiles(dtsServer)) {
  const rel = relative(dtsServer, file)
  copyDeclaration(file, join(staging, rel), true)
}

const dtsTui = join(dtsStaging, "tui")
const tuiIndex = join(dtsTui, "index.d.ts")
if (!existsSync(tuiIndex)) {
  console.error("missing tui/index.d.ts declaration output")
  process.exit(1)
}
copyDeclaration(tuiIndex, join(staging, "tui.d.ts"), true)

const dtsShared = join(dtsStaging, "gui", "lib")
for (const file of declarationFiles(dtsShared)) {
  const rel = relative(dtsShared, file)
  copyDeclaration(file, join(staging, "lib", rel), false)
}

rmSync(dtsStaging, { recursive: true, force: true })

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
    ? "built dist/index.js + dist/tui.js + dist/rpc.js + declarations (GUI is source-only in gui/)"
    : "built dist/index.js + dist/tui.js + dist/rpc.js + dist/python + declarations (GUI is source-only in gui/)",
)
