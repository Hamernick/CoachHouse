import "server-only"
import { isDeepStrictEqual } from "node:util"
import { PDFDocument } from "pdf-lib"
import { z } from "zod"
import {
  readGeneratedDocument,
  stageGeneratedDocument,
} from "@/features/document-editing/server"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import {
  binaryDocumentProvenance,
  documentSourceRevision,
  renderDocumentDownload,
  type BinaryDocumentFormat,
} from "./managed-document-download"

const contentTypes = {
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
} as const

type Scope<F extends BinaryDocumentFormat = BinaryDocumentFormat> = {
  organizationId: string
  userId: string
  runId: string
  canvasId: string | null
  digest: string
  format: F
}
type Source = Parameters<typeof renderDocumentDownload>[0]
type Client = ReturnType<typeof createSupabaseAdminClient>
const digest = z.string().regex(/^[0-9a-f]{64}$/)
const receiptSchema = z.object({
  state: z.enum(["staged", "committed", "abandoned", "cleaned"]),
  requestId: z.uuid(),
  fileId: z.uuid(),
  versionId: z.uuid(),
  bucket: z.literal("org-documents"),
  path: z.string(),
  sizeBytes: z.int().positive().max(1048576),
  sha256: digest,
  sourceRevision: digest,
  sectionUpdatedAt: z.string().min(1),
  templateVersion: z.literal(2),
  sourceKind: z.enum(["private_editor", "grant_plan"]).optional(),
})
type Receipt = z.infer<typeof receiptSchema>
type Facts = Pick<
  Receipt,
  "sourceRevision" | "sectionUpdatedAt" | "sizeBytes" | "sha256"
>
const unavailable = () => new Error("This saved file version is unavailable.")

class VersionCommandError extends Error {
  constructor(readonly code: string) {
    super("Document version command failed.")
  }
}

async function receipt(
  client: Client,
  scope: Scope,
  requestId: string,
  action: "reserve" | "commit" | "read" | "abandon" | "finish_cleanup",
  facts?: Facts
) {
  const args = {
    p_action: action,
    p_request: requestId,
    p_run: scope.runId,
    p_org: scope.organizationId,
    p_actor: scope.userId,
    p_canvas: scope.canvasId,
    p_source_digest: scope.digest,
    ...(facts && {
      p_source_revision: facts.sourceRevision,
      p_section_updated_at: facts.sectionUpdatedAt,
      p_sha256: facts.sha256,
      p_size: facts.sizeBytes,
    }),
  }
  const { data, error } = scope.format === "pdf"
    ? await client.rpc("manage_generated_grant_pdf", args)
    : await client.rpc("manage_generated_grant_file", { ...args, p_format: scope.format })
  if (error) throw new VersionCommandError(error.code)
  if (
    action === "read" &&
    z.object({ state: z.literal("absent") }).safeParse(data).success
  )
    return null
  const saved = receiptSchema.parse(data)
  if (
    saved.requestId !== requestId ||
    saved.path !==
      `${scope.organizationId}/library/versions/${saved.fileId}/${requestId}.${scope.format}` ||
    (facts &&
      (saved.sha256 !== facts.sha256 ||
        saved.sourceRevision !== facts.sourceRevision ||
        saved.sectionUpdatedAt !== facts.sectionUpdatedAt ||
        saved.sizeBytes !== facts.sizeBytes))
  )
    throw unavailable()
  return saved
}

function reference<F extends BinaryDocumentFormat>(saved: Receipt, format: F) {
  return {
    fileId: saved.fileId,
    versionId: saved.versionId,
    requestId: saved.requestId,
    sourceRevision: saved.sourceRevision,
    sizeBytes: saved.sizeBytes,
    sha256: saved.sha256,
    templateVersion: saved.templateVersion,
    contentType: contentTypes[format],
  }
}

async function discardStage(client: Client, scope: Scope, stage: Receipt) {
  const fenced = await receipt(client, scope, stage.requestId, "abandon")
  if (
    fenced?.state !== "abandoned" ||
    !isDeepStrictEqual(reference(fenced, scope.format), reference(stage, scope.format))
  )
    return
  const removed = await client.storage
    .from("org-documents")
    .remove([fenced.path])
  if (!removed.error)
    await receipt(client, scope, stage.requestId, "finish_cleanup")
}

export async function saveGrantFile<F extends BinaryDocumentFormat>(
  scope: Scope<F>,
  requestId: string,
  expectedRevision: string,
  source: Source
) {
  const client = createSupabaseAdminClient({
    actorId: scope.userId,
    requestTimeoutMs: 15000,
  })
  const prior = await receipt(client, scope, requestId, "read")
  if (prior && prior.sourceRevision !== expectedRevision) throw unavailable()
  if (prior?.state === "committed") return reference(prior, scope.format)
  if (prior?.state === "cleaned") throw unavailable()
  if (
    prior?.state === "abandoned" ||
    !source.lastUpdated ||
    documentSourceRevision(source) !== expectedRevision
  ) {
    if (prior) await discardStage(client, scope, prior)
    throw unavailable()
  }
  const file = await renderDocumentDownload(source, scope.format)
  if ("error" in file || file.bytes.byteLength > 1048576) throw unavailable()
  if (scope.format === "pdf") {
    const pdf = await PDFDocument.load(file.bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    })
    if (pdf.isEncrypted || pdf.getPageCount() < 1 || pdf.getPageCount() > 250)
      throw unavailable()
  }
  const provenance = binaryDocumentProvenance(scope, source, scope.format, file.bytes)
  const facts = {
    sourceRevision: expectedRevision,
    sectionUpdatedAt: source.lastUpdated,
    sha256: provenance.sha256,
    sizeBytes: provenance.sizeBytes,
  }
  const stage = await receipt(client, scope, requestId, "reserve", facts)
  if (!stage) throw unavailable()
  if (stage.state === "committed") return reference(stage, scope.format)
  if (stage.state !== "staged") throw unavailable()
  let committed
  try {
    await stageGeneratedDocument(
      client,
      { organizationId: scope.organizationId, fileId: stage.fileId, requestId },
      file.bytes, scope.format
    )
    committed = await receipt(client, scope, requestId, "commit", facts)
  } catch (error) {
    // A concurrent retry or a lost acknowledgement can leave a committed receipt.
    committed = await receipt(client, scope, requestId, "read").catch(
      () => null
    )
    if (committed?.state !== "committed") {
      if (
        error instanceof VersionCommandError &&
        ["40001", "42501", "23514"].includes(error.code)
      )
        await discardStage(client, scope, stage)
      throw error
    }
  }
  if (
    committed?.state !== "committed" ||
    !isDeepStrictEqual(reference(committed, scope.format), reference(stage, scope.format))
  )
    throw unavailable()
  return reference(committed, scope.format)
}

async function downloadCommitted<F extends BinaryDocumentFormat>(
  client: Client,
  organizationId: string,
  format: F,
  authorize: () => Promise<Receipt | null>
) {
  const saved = await authorize()
  if (
    saved?.state !== "committed" ||
    saved.path !==
      `${organizationId}/library/versions/${saved.fileId}/${saved.requestId}.${format}`
  )
    throw unavailable()
  const bytes = await readGeneratedDocument(
    client,
    { organizationId, fileId: saved.fileId, requestId: saved.requestId },
    { size: saved.sizeBytes, hash: saved.sha256 }, format
  )
  if (!isDeepStrictEqual(saved, await authorize())) throw unavailable()
  return {
    version: reference(saved, format),
    filename: `${saved.sourceKind === "private_editor" ? "document" : "grant-plan"}-${saved.versionId}.${format}`,
    bytes,
  }
}

export async function readGrantFile<F extends BinaryDocumentFormat>(scope: Scope<F>, requestId: string) {
  const client = createSupabaseAdminClient({
    actorId: scope.userId,
    requestTimeoutMs: 15000,
  })
  return downloadCommitted(client, scope.organizationId, scope.format, () =>
    receipt(client, scope, requestId, "read")
  )
}

export async function openSavedGrantFile<F extends BinaryDocumentFormat>(
  format: F,
  organizationId: string,
  actorId: string,
  fileId: string,
  versionId: string
) {
  const client = createSupabaseAdminClient({ actorId, requestTimeoutMs: 15000 })
  return downloadCommitted(client, organizationId, format, async () => {
    const args = {
      p_org: organizationId,
      p_actor: actorId,
      p_file: fileId,
      p_version: versionId,
    }
    let result = format === "pdf"
      ? await client.rpc("read_saved_generated_grant_pdf", args)
      : await client.rpc("read_saved_generated_grant_file", { ...args, p_format: format })
    if (result.error?.code === "42501")
      result = await client.rpc("read_saved_private_editor_file", { ...args, p_format: format })
    if (result.error) throw unavailable()
    const saved = receiptSchema.parse(result.data)
    if (saved.fileId !== fileId || saved.versionId !== versionId)
      throw unavailable()
    return saved
  })
}

const historyPage = z.strictObject({
  versions: z
    .array(
      z.strictObject({
        fileId: z.uuid(),
        versionId: z.uuid(),
        sequence: z.int().nonnegative(),
      })
    )
    .max(20),
  nextBeforeSequence: z.int().nonnegative().nullable(),
})

export async function listSavedGrantFiles(
  format: BinaryDocumentFormat,
  organizationId: string,
  actorId: string,
  sectionId: string,
  before: number | null,
  limit: number
) {
  const client = createSupabaseAdminClient({ actorId, requestTimeoutMs: 15000 })
  const args = {
    p_org: organizationId,
    p_actor: actorId,
    p_section: sectionId,
    p_before_sequence: before,
    p_limit: limit,
  }
  let result = format === "pdf"
    ? await client.rpc("list_saved_generated_grant_pdfs", args)
    : await client.rpc("list_saved_generated_grant_files", { ...args, p_format: format })
  if (result.error?.code === "42501")
    result = await client.rpc("list_saved_private_editor_files", { ...args, p_format: format })
  if (result.error) throw unavailable()
  const page = historyPage.parse(result.data)
  if (
    page.versions.length > limit ||
    page.versions.some(
      (v, i) =>
        v.sequence >= (i ? page.versions[i - 1].sequence : (before ?? Infinity))
    ) ||
    (page.nextBeforeSequence !== null &&
      page.nextBeforeSequence !== page.versions.at(-1)?.sequence)
  )
    throw unavailable()
  return page
}
