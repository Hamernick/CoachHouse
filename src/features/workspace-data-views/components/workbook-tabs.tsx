"use client"

import { useEffect, useState } from "react"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { runDataViewCommand } from "../source-actions"

const tabsSchema = z.array(z.object({ viewId: z.uuid(), name: z.string().min(1) })).max(16)

export function WorkbookTabs({ organizationId, viewId, canvasId, blocked, onSelect }: {
  organizationId: string; viewId: string; canvasId?: string; blocked: boolean; onSelect: (id: string) => void
}) {
  const [tabs, setTabs] = useState<z.infer<typeof tabsSchema>>([])
  const [error, setError] = useState(false)
  useEffect(() => {
    let generation = 0
    const read = async () => {
      const ticket = ++generation
      setTabs([]); setError(false)
      try {
        const result = await runDataViewCommand({ action: "workbook_tabs", organizationId, viewId, canvasId })
        if (generation !== ticket) return
        const parsed = tabsSchema.safeParse(result.ok ? result.data : null)
        if (parsed.success && (!parsed.data.length || parsed.data.some(tab => tab.viewId === viewId))) setTabs(parsed.data)
        else setError(true)
      } catch { if (generation === ticket) setError(true) }
    }
    void read()
    const unsubscribe = subscribeWorkspaceAccessChanged(organizationId, () => { void read() })
    window.addEventListener("focus", read)
    return () => { generation++; unsubscribe(); window.removeEventListener("focus", read) }
  }, [organizationId, viewId, canvasId])
  if (!error && !tabs.length) return null
  return <nav aria-label="Workbook sheets" className="flex shrink-0 items-center gap-1 overflow-x-auto border-t bg-muted/30 px-2 py-1">
    {error && <span role="status" className="text-xs">Workbook tabs unavailable.</span>}
    {tabs.map(tab => <Button key={tab.viewId} type="button" variant={tab.viewId === viewId ? "secondary" : "ghost"} size="sm"
      aria-current={tab.viewId === viewId ? "page" : undefined} disabled={blocked}
      onClick={() => onSelect(tab.viewId)}>{tab.name}</Button>)}
  </nav>
}
