export type RpcResponseLike = {
  readonly ok?: unknown
  readonly status?: unknown
  readonly json?: unknown
  readonly text?: unknown
  readonly error?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object"
}

/**
 * Server.RpcAsync returns an HTTP-like response. The RPC output can be wrapped
 * as `{ output }`, `{ data: { output } }` or `{ data }` depending on the host
 * version; unwrap all of them and fall back to the body itself.
 */
export function unwrapRpcOutput(json: unknown): unknown {
  if (!isRecord(json)) return json
  if ("data" in json) {
    const data = json.data
    if (isRecord(data) && "output" in data) return data.output
    if (isRecord(json) && "output" in json) return json.output
    return data
  }
  if ("output" in json) return json.output
  return json
}

/**
 * RPC events can carry the emitted payload directly or wrap it as `data` /
 * `output`. Peel only wrapper keys so a settings envelope keeps `settings`.
 */
export function unwrapEventPayload(data: unknown): unknown {
  let value = data
  for (let depth = 0; depth < 4; depth += 1) {
    if (!isRecord(value)) return value
    if ("output" in value) {
      value = value.output
      continue
    }
    if ("data" in value && !("settings" in value) && !("running" in value)) {
      value = value.data
      continue
    }
    return value
  }
  return value
}

export function rpcErrorMessage(response: RpcResponseLike): string {
  if (typeof response.error === "string" && response.error !== "") {
    return response.error
  }
  if (isRecord(response.json)) {
    if (typeof response.json.message === "string" && response.json.message !== "") {
      return response.json.message
    }
    if (typeof response.json.error === "string" && response.json.error !== "") {
      return response.json.error
    }
  }
  if (typeof response.text === "string" && response.text.trim() !== "") {
    return response.text.trim()
  }
  if (typeof response.status === "number" && response.status > 0) {
    return `HTTP ${response.status}`
  }
  return "The server did not respond."
}

export function rpcOutput(response: RpcResponseLike): unknown {
  if (response.ok !== true) throw new Error(rpcErrorMessage(response))
  return unwrapRpcOutput(response.json)
}

export function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message !== "") return cause.message
  if (cause !== null && typeof cause === "object" && "message" in cause) {
    const message = (cause as { message?: unknown }).message
    if (message !== undefined && message !== null) {
      const text = String(message)
      if (text !== "") return text
    }
  }
  return String(cause)
}
