"use client"

import { ComposerTooltip } from "@/components/workspace/composer-tooltip"
import { useContext, useEffect, useRef, useState, type ReactNode } from "react"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"
import { Button } from "@/components/ui/button"
import { ParticleTextarea } from "@/components/ui/particle-ui"
import { planningTitle, usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { WorkComposerContext } from "@/components/workspace/work-composer-context"

import { chatComposerClass } from "@/components/workspace/workspace-chat-loading"

export function PlanningComposerSlot({ children, disabled, inlineObjective }: { children: ReactNode; disabled: boolean; inlineObjective?: boolean }) {
  const planning = usePlanningComposer()
  const workToolbar = useContext(WorkComposerContext)?.toolbarRef
  const intent = inlineObjective && planning?.intent?.command ? null : planning?.intent
  const title = useRef<HTMLTextAreaElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const wasActive = useRef(false)
  useEffect(() => {
    setFailed(false)
    if (intent) {
      const field = title.current
      field?.focus({ preventScroll: true })
      if (intent.command && field) field.setSelectionRange(field.value.length, field.value.length)
    }
    else if (wasActive.current) slot.current?.querySelector("textarea")?.focus({ preventScroll: true })
    wasActive.current = Boolean(intent)
  }, [intent, planning?.focusVersion])

  if (!intent && !children) return null
  const titleValue = planningTitle(planning?.draft ?? "", intent)
  return <div ref={slot} className="grid min-w-0">
    <div className="col-start-1 row-start-1 min-w-0" inert={Boolean(intent)} style={{ visibility: intent ? "hidden" : undefined }}>{children}</div>
    {planning && intent && <form aria-label={`Create ${intent.kind}`} className={`${chatComposerClass} col-start-1 row-start-1 justify-between`}
      onSubmit={async event => {
        event.preventDefault()
        if (disabled || planning.pending) return
        try { setFailed(!await planning.submit()) } catch { setFailed(true) }
      }}>
      <ParticleTextarea ref={title} rows={1} maxLength={intent.command ? 2000 : intent.maxLength} aria-label={`${intent.kind} title`}
        placeholder={`Enter ${intent.kind} title…`}
        className={`min-w-0 border-0 bg-transparent shadow-none ${intent.command ? "text-blue-700 dark:text-blue-300" : ""}`}
        value={planning.draft} disabled={disabled || planning.pending}
        onChange={event => {
          setFailed(false)
          if (intent.command && !event.target.value) planning.clear()
          else planning.setDraft(event.target.value)
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          if (event.key === "Escape" || (event.key === "Backspace" && !planning.draft)) {
            event.preventDefault(); event.stopPropagation(); planning.clear()
          } else if (event.key === "Enter") {
            event.preventDefault(); event.currentTarget.form?.requestSubmit()
          }
        }} />
      <div data-composer-toolbar className="flex items-center justify-between">
        <div className="flex min-w-0 items-center gap-1">
          {!intent.command && <ComposerTooltip label="Remove"><Button type="button" variant="ghost" size="sm" aria-label={`Remove /${intent.kind} command`}
            className="disabled:pointer-events-auto text-blue-700 hover:text-blue-800 dark:text-blue-300 dark:hover:text-blue-200"
            disabled={planning.pending} onClick={planning.clear}>/{intent.kind} ×</Button></ComposerTooltip>}
          {workToolbar && <div ref={workToolbar} data-work-toolbar />}
        </div>
        <ComposerTooltip label="Create"><Button type="submit" size="icon" aria-label={`Add ${intent.kind}`} className="size-9 rounded-full disabled:pointer-events-auto [@media(pointer:coarse)]:size-11"
          disabled={disabled || planning.pending || !titleValue || titleValue.length > intent.maxLength}><ArrowUp aria-hidden /></Button></ComposerTooltip>
      </div>
      {failed && <p role="alert" className="text-sm">Not saved. Your draft is kept.</p>}
    </form>}
  </div>
}
