import { Rpc } from "@opencode/plugin/rpc"
import { debugContract } from "../gui/lib/contracts"

/**
 * Host binding for the shared debug contract. The Desktop GUI imports the
 * pure data from gui/lib/contracts.ts instead of this module.
 */
export const SnakeGameDebugRpc = Rpc.define(debugContract)
