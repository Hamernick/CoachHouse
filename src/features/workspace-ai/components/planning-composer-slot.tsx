"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"
import { Button } from "@/components/ui/button"
import { ParticleTextarea } from "@/components/ui/particle-ui"
import { usePlanningComposer } from "@/components/workspace/planning-composer-context"

export const chatComposerClass = "nodrag nopan nowheel relative flex min-w-0 flex-col gap-1 rounded-2xl border border-border bg-background p-2 shadow-none"

export function PlanningComposerSlot({ children, disabled }: { children: ReactNode; disabled: boolean }) {
  const planning = usePlanningComposer()
  const intent = planning?.intent
  const title = useRef<HTMLTextAreaElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const wasActive = useRef(false)
  useEffect(() => {
    setFailed(false)
    if (intent) title.current?.focus({ preventScroll: true })
    else if (wasActive.current) slot.current?.querySelector("textarea")?.focus({ preventScroll: true })
    wasActive.current = Boolean(intent)
  }, [intent, planning?.focusVersion])

  if (!intent && !children) return null
  return <div ref={slot} className="grid min-w-0">
    <div className="col-start-1 row-start-1 min-w-0" inert={Boolean(intent)} style={{ visibility: intent ? "hidden" : undefined }}>{children}</div>
    {planning && intent && <form aria-label={`Create ${intent.kind}`} className={`${chatComposerClass} col-start-1 row-start-1 justify-between`}
      onSubmit={async event => {
        event.preventDefault()
        if (disabled || planning.pending) return
        try { setFailed(!await planning.submit()) } catch { setFailed(true) }
      }}>
      <ParticleTextarea ref={title} rows={1} maxLength={intent.maxLength} aria-label={`${intent.kind} title`}
        placeholder={`Enter ${intent.kind} title…`} className="min-w-0 border-0 bg-transparent shadow-none"
        value={planning.draft} disabled={disabled || planning.pending}
        onChange={event => { setFailed(false); planning.setDraft(event.target.value) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          if (event.key === "Escape" || (event.key === "Backspace" && !planning.draft)) {
            event.preventDefault(); event.stopPropagation(); planning.clear()
          } else if (event.key === "Enter") {
            event.preventDefault(); event.currentTarget.form?.requestSubmit()
          }
        }} />
      <div className="flex items-center justify-between">
        <Button type="button" variant="ghost" size="sm" aria-label={`Remove /${intent.kind} command`}
          disabled={planning.pending} onClick={planning.clear}>/{intent.kind} ×</Button>
        <Button type="submit" size="icon" aria-label={`Add ${intent.kind}`} className="size-9 rounded-full [@media(pointer:coarse)]:size-11"
          disabled={disabled || planning.pending || !planning.draft.trim() || planning.draft.trim().length > intent.maxLength}><ArrowUp aria-hidden /></Button>
      </div>
      {failed && <p role="alert" className="text-sm">Not saved. Your draft is kept.</p>}
    </form>}
  </div>
}
