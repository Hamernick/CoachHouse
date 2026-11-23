"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right"
import ListFilter from "lucide-react/dist/esm/icons/list-filter"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { Particle, ParticleResponsibility } from "@/features/workspace-particles/client"
import { orderedObjectives } from "../lib/particle-objective-order"
import { WorkPlanPreview } from "./work-plan-preview"
import styles from "./work-sidebar.module.css"

type Props = {
  particles: readonly Particle[]
  viewerId: string
  onOpenNode: (id: string) => void
}

function assignedTo(value: ParticleResponsibility | undefined, viewerId: string) {
  return value?.ownerId === viewerId || value?.contributorIds.includes(viewerId)
}

export function WorkSidebar({ particles, viewerId, onOpenNode }: Props) {
  const listId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(true)
  const [filter, setFilter] = useState("all")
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
  const rows = objectives.filter(objective => {
    if (filter === "all" || assignedTo(objective.responsibility, viewerId)) return true
    return objective.data.planning?.plans.some(plan => plan.particleIds.some(id => {
      const step = byId.get(id)
      if (!step || step.status === "done") return false
      const assignment = plan.assignments?.find(member => member.particleId === id)
      return assignedTo(assignment?.responsibility ?? step.responsibility, viewerId)
    }))
  })
  const active = objectives.find(item => item.id === (preview ?? selected))
  function closePlan() {
    setSelected(null)
    setPreview(null)
    toggle.current?.focus()
  }
  return (
    <Popover open={Boolean(expanded && active)}>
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
        {expanded && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className={styles.filter}
            data-active={filter === "mine"} aria-label={filter === "mine" ? "Filter work, Mine selected" : "Filter work"}>
            <ListFilter aria-hidden />
          </Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end"><DropdownMenuRadioGroup value={filter} onValueChange={setFilter}>
            <DropdownMenuRadioItem value="all">All workspace work</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="mine">Mine</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup></DropdownMenuContent>
        </DropdownMenu>}
      </div>
      <div id={listId} hidden={!expanded} className={styles.list}>
        {rows.map(objective => (
          <Button key={objective.id} variant="ghost" size="sm" className={styles.row} aria-pressed={selected === objective.id}
            onPointerEnter={event => { if (event.pointerType === "mouse") setPreview(objective.id) }}
            onFocus={() => setPreview(objective.id)}
            onClick={() => { setSelected(objective.id); setPreview(null) }}>
            <span>{objective.title}</span>
          </Button>
        ))}
        {!rows.length && filter === "mine" && <p className={styles.empty}>No work assigned to you.</p>}
      </div>
    </aside></PopoverAnchor>
    {expanded && active && <PopoverContent side="right" align="start" sideOffset={4} collisionPadding={8}
      className={styles.preview} onPointerEnter={cancelHoverExit} onPointerLeave={leavePreview}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
      onEscapeKeyDown={event => { event.preventDefault(); closePlan() }}>
      <WorkPlanPreview objective={active} byId={byId} pinned={selected === active.id}
        onOpenNode={onOpenNode} onClose={closePlan} />
    </PopoverContent>}
    </Popover>
  )
}
