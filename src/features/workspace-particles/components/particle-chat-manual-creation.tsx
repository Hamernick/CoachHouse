"use client"

import type { CommandsOption } from "@openai/chatkit-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useSearchParams } from "next/navigation"
import { usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { particleChatCommands, type ManualParticleKind } from "../lib/chatkit-particle-commands"
import { composerMenuIcon } from "./particle-composer-menu-icons"

export function ParticleChatManualCreation({ onBrowse, onCreate, disabled, children }: {
  onBrowse: (query: string) => void
  onCreate: (type: "objective" | "activity", title: string) => Promise<boolean>
  disabled: boolean
  children: (commands: CommandsOption) => ReactNode
}) {
  const mode = useSearchParams().get("chat")
  const native = mode === "native" || mode === "chatkit"
  const planning = usePlanningComposer()
  const field = useRef<HTMLInputElement>(null)
  const [failed, setFailed] = useState(false)
  const intent = planning?.intent
  useEffect(() => {
    setFailed(false)
    field.current?.focus({ preventScroll: true })
  }, [planning?.focusVersion])
  const choose = (kind: ManualParticleKind) => planning?.choose({
    kind, maxLength: 240, submit: title => onCreate(kind === "resource" ? "activity" : kind, title),
  })
  const { Icon, color } = composerMenuIcon(intent?.kind === "opportunity" ? "finance" : intent?.kind === "resource" ? "activity" : intent?.kind ?? "")
  if (!native) return children(particleChatCommands(onBrowse, planning ? choose : undefined))
  return <>
    <div hidden={Boolean(intent)}>{children(particleChatCommands(onBrowse, planning ? choose : undefined))}</div>
    {planning && intent && <form aria-label={`Create ${intent.kind}`} className="nodrag nopan nowheel flex flex-wrap items-center gap-2 rounded-2xl border bg-background p-2"
      onSubmit={async event => {
        event.preventDefault()
        if (disabled || planning.pending) return
        try { setFailed(!await planning.submit()) } catch { setFailed(true) }
      }}>
      <Button type="button" variant="ghost" size="sm" aria-label={`Remove /${intent.kind} command`}
        disabled={planning.pending} onClick={planning.clear}>
        <Icon className={color} aria-hidden />/{intent.kind}
      </Button>
      <Input ref={field} aria-label={`${intent.kind} title`} placeholder="Title…" className="min-w-20 flex-1"
        maxLength={intent.maxLength} value={planning.draft} disabled={disabled || planning.pending}
        onChange={event => { setFailed(false); planning.setDraft(event.target.value) }}
        onKeyDown={event => {
          if (event.key === "Escape" || (event.key === "Backspace" && !planning.draft)) {
            event.preventDefault()
            planning.clear()
          }
        }} />
      <Button type="submit" size="icon" aria-label={`Add ${intent.kind}`}
        disabled={disabled || planning.pending || !planning.draft.trim() || planning.draft.trim().length > intent.maxLength}>
        <ArrowUp aria-hidden />
      </Button>
      {failed && <p role="alert" className="w-full text-sm">Not saved. Your draft is kept.</p>}
    </form>}
  </>
}
