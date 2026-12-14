import { Rpc } from "@opencode/plugin/rpc"

const Settings = {
  type: "object",
  properties: {
    enabled: { type: "boolean" },
    opacity: { type: "number" },
    tickMs: { type: "integer" },
    cellSize: { type: "integer" },
    initialLetters: { type: "integer" },
    letterCount: { type: "integer" },
    spawnIntervalMs: { type: "integer" },
    timeoutSeconds: { type: "integer" },
    command: { type: "string" },
    debug: { type: "boolean" },
  },
  required: [
    "enabled",
    "opacity",
    "tickMs",
    "cellSize",
    "initialLetters",
    "letterCount",
    "spawnIntervalMs",
    "timeoutSeconds",
    "command",
    "debug",
  ],
  additionalProperties: false,
} as const

const Envelope = {
  type: "object",
  properties: { settings: Settings },
  required: ["settings"],
  additionalProperties: false,
} as const

const Status = {
  type: "object",
  properties: {
    version: { type: "string" },
    running: { type: "boolean" },
    command: { type: "string" },
    source: { type: "string" },
    lastError: { type: "string" },
    debugPath: { type: "string" },
    debugBytes: { type: "number" },
  },
  required: [
    "version",
    "running",
    "command",
    "source",
    "lastError",
    "debugPath",
    "debugBytes",
  ],
  additionalProperties: false,
} as const

const Check = {
  type: "object",
  properties: {
    id: { type: "string" },
    label: { type: "string" },
    status: { type: "string", enum: ["ok", "warn", "fail"] },
    details: { type: "string" },
  },
  required: ["id", "label", "status", "details"],
  additionalProperties: false,
} as const

const Diagnostics = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    checks: { type: "array", items: Check },
  },
  required: ["ok", "checks"],
  additionalProperties: false,
} as const

const Empty = { type: "object", additionalProperties: false } as const

/**
 * The shared settings and process-control RPC. The TUI reads and writes the
 * same object the server uses; `play` and `stop` control the game window.
 */
export const SnakeGameRpc = Rpc.define({
  id: "snake-game.control",
  methods: {
    get: { input: Empty, output: Envelope },
    set: { input: Envelope, output: Envelope },
    reset: { input: Empty, output: Envelope },
    status: { input: Empty, output: Status },
    play: { input: Empty, output: Status },
    stop: { input: Empty, output: Status },
    diagnose: { input: Empty, output: Diagnostics },
    clearDebug: { input: Empty, output: Status },
  },
  events: {
    updated: { schema: Envelope },
    statusChanged: { schema: Status },
  },
})

export type SettingsEnvelope = { settings: import("./settings").Settings }

export type StatusResponse = {
  version: string
  running: boolean
  command: string
  source: string
  lastError: string
  debugPath: string
  debugBytes: number
}
