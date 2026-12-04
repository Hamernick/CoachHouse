"use client"

import { profileDocumentLibrarySchema } from "@/lib/organization/document-library-schema"
import { type DocumentListReader, documentLibraryUrl, useDocumentLibraryRead, type DocumentLibraryScope } from "./use-document-library-read"

async function readProfileLibrary(readList: DocumentListReader, scope: DocumentLibraryScope) {
  const data = await readList(documentLibraryUrl("/api/account/organization-document-library", scope), profileDocumentLibrarySchema.parse)
  if (data.userId !== scope.userId || data.organizationId !== scope.organizationId) throw new Error("Document scope changed.")
  return data
}

export function useProfileDocumentLibrary(scope: DocumentLibraryScope, refreshKey: string) {
  return useDocumentLibraryRead(scope, readProfileLibrary, refreshKey)
}
export type ProfileDocumentLibrary = ReturnType<typeof useProfileDocumentLibrary>
