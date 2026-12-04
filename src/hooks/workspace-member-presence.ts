export type WorkspaceMemberPresence = {
  viewerId: string
  memberIds: readonly string[]
  onChange: (onlineIds: Set<string>) => void
}

// Peers can match their roster without broadcasting account IDs across rooms.
export async function workspacePresenceKeys(room: string, ids: readonly string[]) {
  const keys = new Map<string, string>()
  if (!globalThis.crypto?.subtle) return keys
  const encoder = new TextEncoder()
  await Promise.all(Array.from(new Set(ids), async id => {
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify([room, id])))
    keys.set(id, Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""))
  }))
  return keys
}

export function onlineWorkspaceMembers(keys: Map<string, string>, sessions: Record<string, { memberKey?: string }[]>) {
  const present = new Set(Object.values(sessions).flatMap(entries => entries.map(entry => entry.memberKey)))
  return new Set(Array.from(keys).filter(([, key]) => present.has(key)).map(([id]) => id))
}
