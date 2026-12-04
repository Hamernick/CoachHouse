"use client"

import { useEffect, useRef, useState } from "react"
import { z } from "zod"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import { pickGoogleDriveFileReferences } from "@/features/google-drive/client"
import type { FormCardScope } from "../lib/form-intake"

const address = { operationId: z.uuid(), spreadsheetId: z.string().regex(/^[\w-]{1,200}$/) }
const review = z.object({ ...address, state: z.literal("review"), destinationName: z.string(), tabTitle: z.string(),
  responseCount: z.int().nonnegative(), columns: z.array(z.string()).min(1), reviewedDigest: z.string().regex(/^[0-9a-f]{64}$/) })
const result = z.discriminatedUnion("state", [review, z.object({ ...address, state: z.literal("delivered"), sheetId: z.int().positive() }),
  z.object({ state: z.literal("idle") }), z.object({ state: z.literal("uncertain"), operationId: z.uuid(), spreadsheetId: address.spreadsheetId.optional() }),
  z.object({ state: z.enum(["changed", "unavailable"]) })])
type Address = { operationId: string; spreadsheetId: string }
type State = { state: "loading" | "idle" } | z.infer<typeof review> | ({ state: "uncertain" } & Address) |
  { state: "delivered"; spreadsheetId: string; sheetId: number }
type Props = { versionId: string; actor: string; card?: FormCardScope; disabled: boolean }
type Action = "pending" | "prepare" | "confirm" | "recover"

export function OrganizationFormSheetCopy({ versionId, actor, card, disabled }: Props) {
  const [state, setState] = useState<State>({ state: "loading" })
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const current = useRef<AbortController | null>(null)
  const selectBusy = useRef(false)
  const mounted = useRef(false)
  const pageId = card?.pageId, placementId = card?.placementId

  async function request(action: Action, target?: Address, digest?: string) {
    if (current.current) return
    const controller = new AbortController()
    current.current = controller; setBusy(true); setError("")
    const timeout = setTimeout(() => controller.abort(), 35_000)
    try {
      const response = await fetch("/api/forms/responses/export", { method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
        body: JSON.stringify({ action, versionId, ...(target && { operationId: target.operationId, spreadsheetId: target.spreadsheetId }),
          ...(pageId && placementId && { card: { pageId, placementId } }),
          ...(action === "confirm" && { reviewedDigest: digest, shareWithSpreadsheetReaders: true }) }) })
      const value = result.parse(await response.json())
      if (current.current !== controller || !mounted.current) return
      if (value.state === "changed") { setState({ state: "idle" }); setError("Responses changed. Select the spreadsheet to review the current version."); return }
      if (value.state === "unavailable" || !response.ok) throw Error("Copy unavailable")
      if ("operationId" in value && target && (value.operationId !== target.operationId || (value.spreadsheetId && value.spreadsheetId !== target.spreadsheetId))) throw Error("Copy changed")
      if (value.state === "uncertain") {
        const spreadsheetId = value.spreadsheetId ?? target?.spreadsheetId
        if (!spreadsheetId) throw Error("Destination unavailable")
        setState({ state: "uncertain", operationId: value.operationId, spreadsheetId })
      } else if (value.state === "review" || value.state === "delivered" || value.state === "idle") setState(value)
    } catch {
      if (current.current !== controller || !mounted.current) return
      if ((action === "confirm" || action === "recover") && target) setState({ state: "uncertain", operationId: target.operationId, spreadsheetId: target.spreadsheetId })
      else if (action === "prepare") setState({ state: "idle" })
      setError(action === "pending" ? "Unable to check for an earlier copy." :
        action === "prepare" ? "Choose a spreadsheet you can edit and check your form access." : "The copy could not be confirmed.")
    } finally {
      clearTimeout(timeout)
      if (current.current === controller) { current.current = null; if (mounted.current) setBusy(false) }
    }
  }

  useEffect(() => {
    mounted.current = true
    void request("pending")
    return () => { mounted.current = false; current.current?.abort(); current.current = null }
    // The parent keys this component to the signed-in actor and form version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor, versionId, pageId, placementId])

  async function choose() {
    if (disabled || busy || selectBusy.current || current.current) return
    selectBusy.current = true; setError(""); setBusy(true)
    try {
      const [file] = await pickGoogleDriveFileReferences(false, "spreadsheets")
      if (file && mounted.current) await request("prepare", { operationId: crypto.randomUUID(), spreadsheetId: file.id })
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "Unable to open Google Sheets.") }
    finally { selectBusy.current = false; if (mounted.current) setBusy(false) }
  }
  const locked = disabled || busy
  return <div className="flex min-w-0 flex-col items-start gap-2">
    {state.state === "loading" && error && <Button type="button" color="secondary" variant="outline" disabled={locked} onClick={() => void request("pending")}>Check previous copy</Button>}
    {state.state === "idle" && <Button type="button" color="secondary" variant="outline" disabled={locked} onClick={() => void choose()}>Copy to Google Sheets</Button>}
    {state.state === "review" && <section aria-label="Review Google Sheets copy" className="grid max-w-full gap-2">
      <p className="break-words text-sm">Copy {state.responseCount} {state.responseCount === 1 ? "response" : "responses"} to a new tab in <strong>{state.destinationName}</strong>?</p>
      <p className="break-all text-sm">New tab: {state.tabTitle}</p>
      <details><summary className="cursor-pointer text-sm">Review {state.columns.length} columns</summary>
        <ul className="max-h-40 list-disc overflow-auto ps-5 text-sm">{state.columns.map((column, i) => <li className="break-words" key={i}>{column}</li>)}</ul></details>
      <p className="text-sm">Everyone who can read this spreadsheet will be able to read the copied responses.</p>
      <div className="flex flex-wrap gap-2"><Button type="button" color="primary" disabled={locked} onClick={() => void request("confirm", state, state.reviewedDigest)}>Confirm copy</Button>
        <Button type="button" color="secondary" variant="outline" disabled={locked} onClick={() => { setError(""); setState({ state: "idle" }) }}>Cancel</Button></div>
    </section>}
    {state.state === "uncertain" && <><p role="status" className="text-sm">Delivery is unconfirmed. Check the original copy before starting another.</p>
      <Button type="button" color="secondary" variant="outline" disabled={locked} onClick={() => void request("recover", state)}>Check delivery</Button></>}
    {state.state === "delivered" && <p role="status" className="text-sm">Copy verified. <a className="underline" href={`https://docs.google.com/spreadsheets/d/${state.spreadsheetId}/edit#gid=${state.sheetId}`} target="_blank" rel="noopener noreferrer">Open Google Sheet</a></p>}
    {state.state === "delivered" && <Button type="button" color="secondary" variant="outline" disabled={locked} onClick={() => void choose()}>Copy to another spreadsheet</Button>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>
}
