import "server-only"

import type { z } from "zod"
import { createFormVersion, formPublicationBindingSchema } from "@/features/organization-forms"
import type { WorkspacePageSnapshot } from "../types"
import { publicationHash, WorkspaceSharingError } from "./page-projection"

type FormPublicationBinding = z.infer<typeof formPublicationBindingSchema>

/** Review identity includes the exact snapshot and page revision. Old publications
 * remain previews until explicitly reviewed and published with an intake binding. */
export function bindPageForms(snapshot: WorkspacePageSnapshot, pageId: string, revision: number,
  bindings: ReadonlyMap<string, FormPublicationBinding> = new Map()) {
  const versions = snapshot.items.flatMap((item) => {
    if (item.content.kind !== "form") return []
    const binding = bindings.get(item.id)
    const sourceBinding = binding ? formPublicationBindingSchema.parse(binding) : undefined
    if (sourceBinding && sourceBinding.placementId !== item.id)
      throw new WorkspaceSharingError("conflict", "This form placement changed. Review it before publishing.")
    // Keep the legacy hash/URL path byte-compatible. Migrated publications also
    // bind the opaque source revision, including ABA changes with identical text.
    const hash = publicationHash({ pageId, revision, item, ...(sourceBinding ? { sourceBinding } : {}) })
    const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
    item.content.intakeVersionId = id
    const version = createFormVersion({ id, formId: sourceBinding?.formId ?? item.id, revision: revision + 1,
      title: item.title, description: item.description ?? "", definition: item.content.definition })
    // Transaction-only metadata: SQL validates and persists the private binding,
    // then strips it from immutable version JSON and public snapshots.
    return [{ ...version, ...(sourceBinding ? { sourceBinding } : {}) }]
  })
  return versions
}
