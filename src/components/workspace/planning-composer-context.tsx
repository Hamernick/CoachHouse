"use client"
import { createContext, useContext, useRef, useState, type ReactNode } from "react"
import { objectiveCommand, readObjectiveCommand } from "@/lib/workspace/composer-commands"

type Intent = { kind: "objective" | "activity" | "resource" | "opportunity"; submit: (title: string) => Promise<boolean>; maxLength: number; command?: typeof objectiveCommand }
type PlanningComposer = {
  intent: Intent | null; draft: string; pending: boolean; focusVersion: number
  choose: (intent: Intent, title?: string) => void; clear: () => void; setDraft: (value: string) => void
  submit: () => Promise<boolean>
}
const Context = createContext<PlanningComposer | null>(null)
export const usePlanningComposer = () => useContext(Context)
export const planningTitle = (draft: string, intent?: Intent | null) => intent?.command ? readObjectiveCommand(draft) ?? "" : draft.trim()

/** Local command draft; existing feature owners retain all creation authority. */
export function PlanningComposerProvider({ children }: { children: ReactNode }) {
  const [intent, setIntent] = useState<Intent | null>(null)
  const [draft, setDraft] = useState("")
  const [pending, setPending] = useState(false)
  const [focusVersion, setFocusVersion] = useState(0)
  const busy = useRef(false)
  const clear = () => { if (!busy.current) { setIntent(null); setDraft(""); setFocusVersion(value => value + 1) } }
  const choose = (next: Intent, title?: string) => {
    if (busy.current) return
    if (title !== undefined) setDraft(title)
    setIntent(next)
    setFocusVersion(value => value + 1)
  }
  const submit = async () => {
    const title = planningTitle(draft, intent)
    if (busy.current || !intent || !title || title.length > intent.maxLength) return false
    busy.current = true; setPending(true)
    try {
      if (!await intent.submit(title)) return false
      setIntent(null); setDraft(""); return true
    } finally { busy.current = false; setPending(false) }
  }
  return <Context.Provider value={{ intent, draft, pending, focusVersion, choose, clear, setDraft, submit }}>{children}</Context.Provider>
}
