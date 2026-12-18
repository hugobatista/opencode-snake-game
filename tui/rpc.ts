import { Rpc } from "@opencode/plugin/rpc"
import { controlContract } from "../gui/lib/contracts"

/**
 * The TUI binds the shared pure contract locally. Server and TUI never need to
 * import each other's host-bound RPC modules.
 */
export const SnakeGameRpc = Rpc.define(controlContract)
