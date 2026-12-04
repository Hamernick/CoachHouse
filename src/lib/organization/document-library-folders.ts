import { z } from "zod"

const folderId = z.uuid()
const name = z.string().trim().min(1).max(80)
const revision = z.number().int().positive()
const items = z.array(z.string().min(1).max(300)).min(1).max(100)
export const documentFolderCommand = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("rename_file"), item: z.string().min(1).max(300), name: z.string().trim().min(1).max(255), previous: z.string().nullable() }),
  z.strictObject({ action: z.literal("favorite"), item: z.string().min(1).max(300), enabled: z.boolean() }),
  z.strictObject({ action: z.literal("move_folder"), folderId, parentId: folderId.nullable(), revision }),
  z.strictObject({ action: z.literal("create"), folderId, parentId: folderId.nullish(), name }),
  z.strictObject({ action: z.literal("rename"), folderId, name, revision }),
  z.strictObject({ action: z.literal("delete"), folderId, revision }),
  z.strictObject({ action: z.literal("move"), folderId: folderId.nullable(), item: z.string().min(1).max(300), fromFolderIds: z.array(folderId) }),
  z.strictObject({ action: z.literal("add"), folderId, items }),
  z.strictObject({ action: z.literal("remove"), folderId, items }),
])
export const documentFolderLibrary = z.object({
  canEdit: z.boolean(), canManage: z.boolean(), roadmapFolderId: folderId.nullish(),
  aliases: z.record(z.string(), z.string()).default({}), favorites: z.array(z.string()).default([]),
  folders: z.array(z.object({ id: folderId, parentId: folderId.nullish(), name, revision, items: z.array(z.string()) })),
})
export type DocumentFolderCommand = z.infer<typeof documentFolderCommand>
export type DocumentFolder = z.infer<typeof documentFolderLibrary>["folders"][number]
