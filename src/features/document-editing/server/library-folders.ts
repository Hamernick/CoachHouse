import { documentListResponse } from "@/lib/organization/document-list-response"
import "server-only"

import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { resolveOptionalAuthenticatedAppContext } from "@/lib/auth/request-context"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { documentFolderCommand, documentFolderLibrary } from "@/lib/organization/document-library-folders"
import { DOCUMENTS } from "@/lib/organization/core-document-definitions"
import { visibleFolderItems } from "./folder-items"

const uploadSlots = DOCUMENTS.map(document => "upload:" + document.kind)
const scope = z.object({ organizationId: z.uuid(), expectedUserId: z.uuid(), canvas: z.union([z.literal("default"), z.uuid()]) })
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } })

export async function handleDocumentFolders(request: NextRequest) {
  if (request.method === "POST") {
    const origin = request.headers.get("origin")
    if (origin && origin !== request.nextUrl.origin) return json({ error: "Invalid request origin." }, 403)
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return json({ error: "Expected a JSON command." }, 415)
  }
  const parsed = scope.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return json({ error: "Invalid folder scope." }, 400)
  const { organizationId: org, expectedUserId: actor, canvas } = parsed.data
  // The root shows folder names only. Resolve document audiences on entering a folder.
  const contents = request.nextUrl.searchParams.get("contents")
  if (contents !== null && contents !== "none" && !z.uuid().safeParse(contents).success)
    return json({ error: "Invalid folder." }, 400)
  const requestedLibrary = (value: unknown) => {
    const library = documentFolderLibrary.parse(value)
    if (contents === null) return library
    return { ...library, aliases: {}, favorites: [], folders: library.folders.map(folder => folder.id === contents ? folder : { ...folder, items: [] }) }
  }
  try {
    const context = await resolveOptionalAuthenticatedAppContext()
    if (!context || context.user.id !== actor || context.activeOrg.orgId !== org) return json({ error: "Folder access required." }, 403)
    const command = request.method === "GET" ? { action: "list" } as const : documentFolderCommand.parse(await request.json().catch(() => null))
    const selected = "item" in command && !(command.action === "favorite" && command.item.startsWith("folder:")) ? [command.item] : "items" in command ? command.items : []
    if (selected.some(key => key.startsWith("note:")) && command.action !== "favorite" && command.action !== "rename_file") return json({ error: "Personal notes cannot be filed here." }, 403)
    if (selected.length) {
      const allowed = await visibleFolderItems(request, org, actor, selected)
      if (selected.some(key => !allowed.has(key))) return json({ error: "A selected document is unavailable." }, 403)
    }
    const db = createSupabaseAdminClient({ actorId: actor })
    // Older databases only understand root creation. Use a distinct command so
    // a child can never silently land at the root during a rolling upgrade.
    const dbCommand = command.action === "create" && command.parentId ? { ...command, action: "create_subfolder" } : command
    const execute = () => db.rpc("document_library_folder_command", { p_org: org, p_canvas: canvas, p_actor: actor, p_command: dbCommand })
    const profileKeys = command.action === "list" && contents !== "none" ? await visibleFolderItems(request, org, actor, ["roadmap:"]) : new Set<string>()
    const result = command.action === "list" ? await db.rpc("document_library_folder_command", {
      p_org: org, p_canvas: canvas, p_actor: actor, p_command: { action: "list", roadmapDefaults: [...uploadSlots, ...[...profileKeys].filter(key => key.startsWith("roadmap:"))] },
    }) : await execute()
    if (result.error) {
      if (result.error.code === "22023") return json({ error: "Choose a destination outside this folder." }, 400)
      if (result.error.code === "23505") return json({ error: "A folder with that name already exists." }, 409)
      if (result.error.code === "23503") return json({ error: command.action === "delete"
        ? "Delete the subfolders before deleting this folder." : "The destination folder is unavailable." }, 409)
      if (result.error.code === "40001") return json({ error: "This folder changed. Reopen it and try again." }, 409)
      if (result.error.code === "42501") return json({ error: "Folder access required." }, 403)
      throw result.error
    }
    if (command.action !== "list") return json({ saved: true })
    const library = requestedLibrary(result.data)
    const keys = [...library.folders.flatMap(folder => folder.items), ...Object.keys(library.aliases), ...library.favorites]
    if (!keys.length) return documentListResponse(request, library)
    const otherKeys = keys.filter(key => !/^(roadmap|policy|upload):/.test(key))
    const allowed = new Set([...profileKeys, ...await visibleFolderItems(request, org, actor, otherKeys)])
    // Source reads may take time. Recheck workspace access and folder membership before disclosure.
    const fresh = await execute()
    if (fresh.error) return json({ error: "Folders unavailable." }, fresh.error.code === "42501" ? 403 : 503)
    const current = requestedLibrary(fresh.data)
    const visibleFolders = new Set(current.folders.map(f => "folder:" + f.id))
    return documentListResponse(request, { ...current,
      favorites: current.favorites.filter(key => visibleFolders.has(key) || allowed.has(key)),
      aliases: Object.fromEntries(Object.entries(current.aliases).filter(([key]) => allowed.has(key))),
      folders: current.folders.map(folder => {
      const items = folder.items.filter(key => allowed.has(key))
      // Empty checklist slots are public labels. Never reveal a private attachment or its location.
      if (folder.id === current.roadmapFolderId && (contents === null || contents === folder.id)) {
        items.push(...uploadSlots.filter(key => !allowed.has(key)))
      }
      return { ...folder, items }
    }) })
  } catch (error) {
    if (error instanceof z.ZodError && request.method !== "GET") return json({ error: "Invalid folder details." }, 400)
    return json({ error: "Folders unavailable. Try again." }, 503)
  }
}
