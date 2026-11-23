"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right"
import Plus from "lucide-react/dist/esm/icons/plus"
import { SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem } from "@/components/ui/sidebar/layout-primitives"
import { ObjectiveInlineTitle } from "./objective-inline-title"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"
import type { Particle } from "@/features/workspace-particles/client"
import { orderedObjectives } from "../lib/particle-objective-order"
import { WorkPlanPreview } from "./work-plan-preview"
import styles from "./work-sidebar.module.css"

type Props = {
  particles: readonly Particle[]
  onCreate?: (title: string) => Promise<boolean>
  pending?: boolean
  onOpenNode: (id: string) => void
}

export function WorkSidebar({ particles, onCreate, pending = false, onOpenNode }: Props) {
  const listId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(true)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancelHoverExit = () => clearTimeout(hoverTimer.current)
  function leavePreview() {
    cancelHoverExit()
    hoverTimer.current = setTimeout(() => setPreview(null), 150)
  }
  useEffect(() => () => clearTimeout(hoverTimer.current), [])
  const byId = useMemo(() => new Map(particles.map(item => [item.id, item])), [particles])
  const objectives = useMemo(() => orderedObjectives(particles).filter(item => item.status !== "done"), [particles])
  const active = objectives.find(item => item.id === (preview ?? selected))
  function closePlan() {
    setSelected(null)
    setPreview(null)
    toggle.current?.focus()
  }
  return (
    <Popover open={Boolean(expanded && active && !adding)}>
    <PopoverAnchor asChild><aside aria-label="Work" className={styles.sidebar} data-work-sidebar data-expanded={expanded}
      onPointerEnter={cancelHoverExit} onPointerLeave={leavePreview}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPreview(null) }}
      onKeyDown={event => {
        if (event.key === "Escape" && (preview || selected)) {
          event.stopPropagation()
          closePlan()
        }
      }}>
      <div className={styles.header}>
        <Button ref={toggle} variant="ghost" size="sm" className={styles.heading}
          aria-expanded={expanded} aria-controls={listId} onClick={() => { setExpanded(!expanded); setPreview(null) }}>
          Work <ChevronRight aria-hidden className={expanded ? "rotate-90" : undefined} />
        </Button>
        {onCreate && <Button ref={addButton} variant="ghost" size="icon" className={styles.add} disabled={pending}
          aria-label="Add work item" title="Add work item" onClick={() => {
            setExpanded(true); setPreview(null); setAdding(true)
            if (adding) document.getElementById(listId)?.querySelector("input")?.focus()
          }}><Plus aria-hidden /></Button>}
      </div>
      <div id={listId} hidden={!expanded} className={styles.list}>
        {(objectives.length > 0 || adding) && <SidebarMenuSub>
        {adding && onCreate && <SidebarMenuSubItem>
          <ObjectiveInlineTitle initial="" label="Work item name" placeholder="Add" compact pending={pending} onSave={onCreate}
            onCancel={() => { setAdding(false); addButton.current?.focus() }} />
        </SidebarMenuSubItem>}
        {objectives.map(objective => (
          <SidebarMenuSubItem key={objective.id}><SidebarMenuSubButton asChild isActive={selected === objective.id}>
          <Button variant="ghost" size="sm" className="justify-start font-normal" aria-pressed={selected === objective.id}
            onPointerEnter={event => { if (event.pointerType === "mouse") setPreview(objective.id) }}
            onFocus={() => setPreview(objective.id)}
            onClick={() => { setSelected(objective.id); setPreview(null) }}>
            <span>{objective.title}</span>
          </Button></SidebarMenuSubButton></SidebarMenuSubItem>
        ))}
        </SidebarMenuSub>}
      </div>
    </aside></PopoverAnchor>
    {expanded && active && !adding && <PopoverContent side="right" align="start" sideOffset={4} collisionPadding={8}
      className={styles.preview} onPointerEnter={cancelHoverExit} onPointerLeave={leavePreview}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
      onEscapeKeyDown={event => { event.preventDefault(); closePlan() }}>
      <WorkPlanPreview objective={active} byId={byId} pinned={selected === active.id}
        onOpenNode={onOpenNode} onClose={closePlan} />
    </PopoverContent>}
    </Popover>
  )
}
