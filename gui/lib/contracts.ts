import type { Settings } from "./settings"

const SettingsSchema = {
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
  properties: { settings: SettingsSchema },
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

const Version = {
  type: "object",
  properties: { version: { type: "string" } },
  required: ["version"],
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

const DebugWrite = {
  type: "object",
  properties: {
    level: { type: "string", enum: ["debug", "warn", "error"] },
    message: { type: "string" },
    details: { type: "string" },
  },
  required: ["level", "message"],
  additionalProperties: false,
} as const

const DebugInfo = {
  type: "object",
  properties: {
    path: { type: "string" },
    bytes: { type: "number" },
  },
  required: ["path", "bytes"],
  additionalProperties: false,
} as const

/**
 * The shared settings and process-control contract. It stays pure so the
 * Desktop GUI can import it; the server and TUI bind it with Rpc.define in
 * their own host modules.
 */
export const controlContract = {
  id: "snake-game.control",
  methods: {
    get: { input: Empty, output: Envelope },
    set: { input: Envelope, output: Envelope },
    reset: { input: Empty, output: Envelope },
    version: { input: Empty, output: Version },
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
} as const

/**
 * The shared debug contract: every surface reports lines to the server, which
 * owns the log file, and the settings page reads its path and clears it.
 */
export const debugContract = {
  id: "snake-game.debug",
  methods: {
    info: { input: Empty, output: DebugInfo },
    write: { input: DebugWrite, output: Empty },
    clear: { input: Empty, output: Empty },
  },
  events: {},
} as const

export type SettingsEnvelope = { settings: Settings }

export type StatusResponse = {
  version: string
  running: boolean
  command: string
  source: string
  lastError: string
  debugPath: string
  debugBytes: number
}

export type VersionResponse = { version: string }

export type CheckStatus = "ok" | "warn" | "fail"

export type DiagnosticCheck = {
  id: string
  label: string
  status: CheckStatus
  details: string
}

export type Diagnostics = {
  ok: boolean
  checks: DiagnosticCheck[]
}

export type DebugLevel = "debug" | "warn" | "error"

export type DebugDetails = Record<string, unknown>

export type DebugWriteInput = {
  level: DebugLevel
  message: string
  details?: string
}

export type DebugInfo = {
  readonly path: string
  readonly bytes: number
}
