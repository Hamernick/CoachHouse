import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { env } from "@/lib/env"
import { ACTIVE_ORGANIZATION_COOKIE } from "@/lib/organization/active-org-cookie"
import { SUPPORT_ORGANIZATION_COOKIE } from "@/lib/organization/support-access"

export function workspaceSessionCookie(request: Request) {
  const project = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]
  const auth = `sb-${project}-auth-token`
  return (request.headers.get("cookie") ?? "").split(";").map(cookie => cookie.trim()).filter(cookie => {
    const name = cookie.split("=", 1)[0]
    return name === auth || (name.startsWith(auth + ".") && /^\d+$/.test(name.slice(auth.length + 1)))
      || name === ACTIVE_ORGANIZATION_COOKIE || name === SUPPORT_ORGANIZATION_COOKIE
  }).join("; ")
}

const local = process.env.NODE_ENV === "development" && !process.env.VERCEL

export function chatKitEndpoint() {
  if (local) return "http://127.0.0.1:3192/chatkit"
  const service = new URL(process.env.WORKSPACE_CHATKIT_SERVICE_URL ?? "")
  if (service.protocol !== "https:" || service.username || service.password) throw new Error("Invalid ChatKit service")
  return new URL("/chatkit", service.origin).href
}

async function signature(timestamp: string, purpose: string, body: string, cookie: string) {
  const key = process.env.WORKSPACE_CHATKIT_BRIDGE_KEY ?? (local
    ? (await readFile(join(process.cwd(), ".next/cache/chatkit-bridge.key"), "utf8")).trim() : "")
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Missing ChatKit bridge key")
  return createHmac("sha256", key).update(JSON.stringify([timestamp, purpose, cookie, body])).digest("hex")
}

export async function verifyInterruptedReply(actor: string, organization: string, canvas: string | null, run: string, text: string, mac: string) {
  if (!/^[a-f0-9]{64}$/.test(mac) || text.length > 1500 || !text.trim()) return false
  const body = JSON.stringify([actor, organization, canvas, run, text])
  const expected = await signature("", "interrupted-reply", body, "")
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(mac, "hex"))
}

export async function bridgeHeaders(purpose: string, body: string, cookie: string) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  return { "content-type": "application/json", cookie, "x-chatkit-time": timestamp,
    "x-chatkit-signature": await signature(timestamp, purpose, body, cookie) }
}

export async function verifyBridge(request: Request, body: string) {
  const timestamp = request.headers.get("x-chatkit-time") ?? ""
  const provided = request.headers.get("x-chatkit-signature") ?? ""
  if (!/^\d{10}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 30 || !/^[a-f0-9]{64}$/.test(provided)) return false
  const expected = await signature(timestamp, "execute", body, request.headers.get("cookie") ?? "")
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(provided, "hex"))
}
