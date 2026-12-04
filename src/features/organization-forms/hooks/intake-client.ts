"use client"
import type { FormCardResponsesCommand, FormIntakeCommand } from "../lib"
import { useRef, useState } from "react"
import { formSourceContentSchema, formSourceSchema, parseFormSourceResult } from "../lib/form-source"
import type { FormSource, FormSourceContent, FormSourceLifecycleCommand, FormSourceResult } from "../lib/form-source"

export class IntakeRequestError extends Error {
  constructor(message: string, public readonly uncertain: boolean, public readonly status = 503) { super(message) }
}
export async function sendFormCommand(command: FormIntakeCommand | FormSourceLifecycleCommand | FormCardResponsesCommand, onSheetAccess?: (actor: string | null) => void): Promise<unknown> {
  try {
    const response = await fetch("/api/public/forms/intake", { method: "POST", credentials: "same-origin",
      cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command),
      signal: AbortSignal.timeout(15_000) })
    const result: unknown = await response.json()
    if (!result || typeof result !== "object") throw new Error("Invalid reply")
    if (!response.ok) {
      if (!("error" in result) || typeof result.error !== "string" || !("uncertain" in result) || typeof result.uncertain !== "boolean") throw new Error("Invalid reply")
      throw new IntakeRequestError(result.error, result.uncertain, response.status)
    }
    if (!("value" in result)) throw new Error("Invalid reply")
    if (onSheetAccess) onSheetAccess("sheetCopyActor" in result && typeof result.sheetCopyActor === "string" ? result.sheetCopyActor : null)
    return result.value
  } catch (error) {
    if (error instanceof IntakeRequestError) throw error
    // A lost reply cannot establish that a mutation failed. All domain mutations
    // carry an operation ID (submissions carry their own durable response ID).
    // Preserve that exact request; authenticated HTTP conflicts/denials above
    // remain certain and take their existing review/access recovery paths.
    throw new IntakeRequestError("Unable to confirm. Retry the same request.", command.action === "submit" || "operationId" in command)
  }
}

export type CreateFormDraft = (input: { organizationId: string; operationId: string; content: FormSourceContent }) => Promise<
  { ok: true; value: FormSourceResult<"create_form_source"> } | { ok: false; code: string; error: string }
>
type DraftWrite = { operationId: string; content: FormSourceContent; source: FormSource | null }
/** One immutable request survives an unknown outcome. Saving never places a form. */
export function useFormDraftPersistence(organizationId: string, create?: CreateFormDraft) {
  const [source, setSource] = useState<FormSource | null>(null)
  const [pending, setPending] = useState(false)
  const [retry, setRetry] = useState<DraftWrite | null>(null)
  const [conflict, setConflict] = useState(false)
  const [review, setReview] = useState<FormSource | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  async function save(content: FormSourceContent) {
    if (!create || busy.current || conflict) return
    const parsed = formSourceContentSchema.safeParse(content)
    if (!parsed.success) { setError("Enter a form name and check the questions."); return }
    const request = retry ?? { operationId: crypto.randomUUID(), content: parsed.data, source }
    busy.current = true; setPending(true); setError(null)
    try {
      let receipt: FormSourceResult<"create_form_source">
      if (request.source) {
        const command = { action: "save_form_source" as const, organizationId, formId: request.source.formId,
          operationId: request.operationId, expectedRevision: request.source.revision, content: request.content }
        receipt = parseFormSourceResult(command, await sendFormCommand(command))
      } else {
        const result = await create({ organizationId, operationId: request.operationId, content: request.content })
        if (!result.ok) throw new IntakeRequestError(result.error, result.code === "unavailable", result.code === "scope" ? 403 : result.code === "conflict" ? 409 : 400)
        receipt = parseFormSourceResult({ schemaVersion: 1, action: "create_form_source", organizationId,
          formId: result.value.formId, operationId: request.operationId, content: request.content }, result.value)
      }
      setSource({ ...request.content, formId: receipt.formId, revision: receipt.revision }); setRetry(null)
    } catch (failure) {
      const preserve = !(failure instanceof IntakeRequestError) || failure.uncertain || ((!request.source || Boolean(retry)) && [401, 403].includes(failure.status))
      setRetry(preserve ? request : null)
      setConflict(!preserve && failure instanceof IntakeRequestError && [401, 403, 409].includes(failure.status))
      setError(failure instanceof IntakeRequestError ? failure.message : "Unable to confirm. Retry the same save.")
    } finally { busy.current = false; setPending(false) }
  }
  async function reviewSaved() {
    if (!source || busy.current || retry) return
    busy.current = true; setPending(true)
    try {
      const command = { action: "read_form_source" as const, organizationId, formId: source.formId }
      setReview(formSourceSchema.parse(parseFormSourceResult(command, await sendFormCommand(command))))
      setError(null)
    } catch { setError("Unable to review the saved form. Your draft is preserved.") }
    finally { busy.current = false; setPending(false) }
  }
  function acceptReview() {
    if (!review) return
    setSource(review); setReview(null); setConflict(false); setError(null)
  }
  return { source, pending, retry: Boolean(retry), conflict, review, error, save, reviewSaved, acceptReview,
    locked: pending || Boolean(retry) || conflict || Boolean(review) }
}
