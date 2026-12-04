import "server-only"
import { createHash } from "node:crypto"
import { correlateAiResponse, reserveAiRun, claimAiRun, settleAiRun, reconcileAiRun, readAiRun } from "@/features/ai-credits"
import { sanitizeHtml } from "@/lib/markdown/sanitize"
import { stripHtml } from "@/lib/markdown/convert"
import { aiDocumentRequestSchema, aiRunProposal } from "../lib"
import { loadAiDocument, requireAiActor } from "./document-context"
import { assertAiDocumentSources } from "./document-source-access"
import { workspaceAiConfig } from "./config"
import { documentInstructions, streamDocumentDraft } from "./provider"
import type { AiStreamPart } from "../types"
import { readAiRequestBody } from "./request-body"
import { loadAiRevisionContext } from "./revision-context"

export async function handleWorkspaceAiDocument(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json({ error: "Request origin not allowed." }, { status: 403 })
  let reservedId: string | null = null
  try {
    const input = aiDocumentRequestSchema.parse(await readAiRequestBody(request))
    const config = workspaceAiConfig(input.target.organizationId)
    if (input.tariffVersion !== config.tariff.version || input.maximumCredits < config.maxCredits)
      throw new Error("The AI price changed. Review the current maximum before continuing.")
    const selection = input.selection
    if (selection && (!/^selection:[0-9a-f-]{36}$/i.test(input.target.sectionId) || !input.target.revision))
      throw new Error("Reopen the text selection before requesting changes.")
    const actor = selection ? { ...await requireAiActor(input.target),
      section: { title: "Selected text", content: sanitizeHtml(selection.html) } } : await loadAiDocument(input.target)
    if (selection && actor.section.content.length > 6000) throw new Error("Select a shorter passage before asking for changes.")
    if (selection && !stripHtml(actor.section.content).trim()) throw new Error("Select some text first.")
    const revision = await loadAiRevisionContext(input.reviseRunId,input.target)
    const target = { ...input.target, title: actor.section.title, content: actor.section.content,
      ...(selection ? {selection: {...selection, html: actor.section.content}} : {}),
      ...(revision ? {revisionSourceRunId:revision.id} : {}) }
    const context = JSON.stringify({ [selection ? "selectedText" : "document"]: { title: target.title, content: target.content }, request: input.prompt,
      ...(revision ? {draftToRevise:revision.content} : {}) })
    if (Buffer.byteLength(context + documentInstructions) + 1024 > config.maxInputBytes) throw new Error("This request exceeds the current context limit.")
    const hash = createHash("sha256").update(JSON.stringify({ target, prompt: input.prompt, tariff: config.tariff,revision })).digest("hex")
    const reserved = await reserveAiRun({ id: input.id, organizationId: actor.organizationId,
      actorId: actor.userId, hash, target, prompt: input.prompt, tariff: config.tariff,
      maxCredits: config.maxCredits, maxCost: config.maxCost })
    if (!reserved.created) {
      await assertAiDocumentSources(input.id, input.target, Boolean(selection), actor)
      return Response.json({ proposal: aiRunProposal(reserved.run) })
    }
    reservedId = input.id
    if (!(await claimAiRun(input.id,actor.userId))) {
      const settled = await settleAiRun({ id: input.id, status: "failed", usage: { input: 0,cachedInput: 0,output: 0 },
        tariff: config.tariff, maxCredits: config.maxCredits, proposal: null,responseId: null })
      await assertAiDocumentSources(input.id, input.target, Boolean(selection), actor)
      return Response.json({ proposal: aiRunProposal(settled) })
    }
    const encoder = new TextEncoder()
    // Finish the bounded provider request after a client disconnect so usage can
    // be settled. Stop is a durable command; SQL releases its customer charge.
    const signal = AbortSignal.timeout(90000)
    const stream = new ReadableStream<Uint8Array>({
      async start(output) {
        const send = (part: AiStreamPart) => { try { output.enqueue(encoder.encode(JSON.stringify(part) + "\n")) } catch { /* client disconnected; accounting still completes */ } }
        let responseId: string | null = null
        let previewWithheld = false
        send({ type: "start", id: input.id })
        try {
          const result = await streamDocumentDraft({ requestId: input.id, model: config.tariff.model, context,
            maxOutputTokens: config.maxOutputTokens, signal,
            selectionOnly: Boolean(selection),
            onText: async text => {
              if (previewWithheld) return
              // Each private preview rechecks the durable run. Withhold on
              // cancellation/revocation or read failure; still collect usage.
              try {
                const [current] = await Promise.all([
                  readAiRun(input.id,actor.organizationId,actor.userId) as Promise<{ status?: string; cancel_requested_at?: string | null } | null>,
                  assertAiDocumentSources(input.id, input.target, Boolean(selection), actor),
                ])
                if (!current || current.cancel_requested_at || current.status !== "running") { previewWithheld = true; return }
                send({ type: "text", text })
              } catch { previewWithheld = true }
            }, onResponse: async id => { responseId=id; await correlateAiResponse(input.id,id) },
          })
          if (!result.usage) throw new Error("The provider has not confirmed usage.")
          const proposal = sanitizeHtml(result.text).trim()
          const status = signal.aborted ? "canceled" : result.completed && stripHtml(proposal).trim() ? "succeeded" : "failed"
          const saved = await settleAiRun({ id: input.id, status, usage: result.usage, tariff: config.tariff,
            maxCredits: config.maxCredits, proposal: status === "succeeded" ? proposal : null, responseId })
          // Revoked members cannot receive the final private document.
          const readable = await readAiRun(input.id,actor.organizationId,actor.userId)
          if (!readable) throw new Error("Your document access changed.")
          await assertAiDocumentSources(input.id, input.target, Boolean(selection), actor)
          send({ type: "proposal", proposal: aiRunProposal(saved) })
        } catch {
          // A disconnected stream is not proof of zero provider cost. Durable
          // reconciliation holds the budget instead of blindly retrying.
          await reconcileAiRun(input.id,responseId).catch(() => undefined)
          send({ type: "error", id: input.id, message: "Request interrupted. Check status to recover the result or release an expired reservation before retrying." })
        } finally { try { output.close() } catch { /* canceled reader */ } }
      },
    })
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } })
  } catch (error) {
    if (reservedId) await reconcileAiRun(reservedId,null).catch(() => undefined)
    return Response.json({ error: error instanceof Error ? error.message : "AI assistance is unavailable.",reserved:Boolean(reservedId) }, { status: 400 })
  }
}
