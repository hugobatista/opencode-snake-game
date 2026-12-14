import { join } from "node:path"
import { defineConfig } from "vite"
import { gui } from "@opencode/plugin/gui/vite"

// The desktop part is one CommonJS bundle: the app evaluates it in every
// window and in its main process. `gui()` compiles Solid JSX, keeps the
// modules the app provides external, and inlines every dynamic import.
//
// `scripts/build.ts` points this at a staging directory and swaps the complete
// tree into place only after every step succeeds.
const outDir = process.env.OPENCODE_SNAKE_GAME_DIST
const outFile =
  outDir === undefined || outDir === ""
    ? undefined
    : join(outDir, "gui-experimental.cjs")

export default defineConfig({
  plugins: [gui(outFile === undefined ? {} : { outFile })],
  build: {
    ...(outDir === undefined || outDir === "" ? {} : { outDir }),
    emptyOutDir: false,
  },
})
