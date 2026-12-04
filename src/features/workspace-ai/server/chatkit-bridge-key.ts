import "server-only"
import { readFileSync } from "node:fs"
import { join } from "node:path"

export function workspaceChatKitBridgeKey(): string | undefined {
  let key = process.env.WORKSPACE_CHATKIT_BRIDGE_KEY
  if (key === undefined && process.env.NODE_ENV === "development" && !process.env.VERCEL) {
    try { key = readFileSync(join(process.cwd(), ".next/cache/chatkit-bridge.key"), "utf8").trim() }
    catch { return undefined }
  }
  return key && /^[a-f0-9]{64}$/.test(key) ? key : undefined
}
