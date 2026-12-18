import { Rpc } from "@opencode/plugin/rpc"
import { controlContract } from "../gui/lib/contracts"

/**
 * Host binding for the shared control contract. The Desktop GUI imports the
 * pure data from gui/lib/contracts.ts instead of this module. The contract
 * includes the read-only `version: { input: Empty, output: Version }` method
 * used by the Desktop About row; server/index.ts registers its handler.
 */
export const SnakeGameRpc = Rpc.define(controlContract)

export type {
  StatusResponse,
  VersionResponse,
  SettingsEnvelope,
  Diagnostics,
} from "../gui/lib/contracts"
