"use client"

import { useContext, useState } from "react"
import { Plus, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useWorkObjectiveCommand, WorkComposerContext, type WorkObjective } from "@/components/workspace/work-composer-context"
import type { ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { cn } from "@/lib/utils"
import { ObjectiveInlineTitle } from "./objective-inline-title"
import { ParticleStatusMark, ParticleStatusLabel } from "./particle-status"
import { WorkItemMenu } from "./work-item-menu"

const rowClass = "min-h-8 gap-2 [@media(pointer:coarse)]:min-h-11"

type ObjectiveWork = NonNullable<React.ContextType<typeof WorkComposerContext>>

function ObjectiveRow({ objective, work, canvasSize }: {
  canvasSize?: ParticleSize
  objective: WorkObjective
  work: ObjectiveWork
}) {
  const [renaming, setRenaming] = useState(false)
  const actions = work.itemActions?.(objective)
  const pending = work.pending ?? false
  const narrow = canvasSize === "small"

  return <li className="nodrag nopan flex min-w-0 flex-wrap items-center">
    {renaming && actions ? <ObjectiveInlineTitle initial={objective.title} label="Work item name" compact stackControls={narrow}
      pending={pending} onSave={actions.rename} onCancel={() => setRenaming(false)} /> : <>
      <div className={cn(rowClass, "min-w-0 flex-1 items-center text-sm font-normal", narrow
        ? "grid grid-cols-[18px_minmax(0,1fr)] gap-x-1 gap-y-0 px-1 py-1"
        : "flex px-2")}>
        <ParticleStatusMark particle={objective} particles={work.particles} />
        <span title={objective.title} className={canvasSize ? "min-w-0 [overflow-wrap:anywhere]" : "truncate"}>{objective.title}</span>
        <ParticleStatusLabel particle={objective} particles={work.particles} hideNotStarted className={narrow ? "col-start-2 ml-0 whitespace-normal pl-0 text-left" : undefined} />
      </div>
      {actions && <WorkItemMenu title={objective.title} actions={actions} pending={pending} rename={() => setRenaming(true)} />}
    </>}
  </li>
}

export function WorkspaceObjectiveList({ beforeCreate, objectiveMode = false, canvasSize }: {
  canvasSize?: ParticleSize
  beforeCreate?: () => void
  objectiveMode?: boolean
}) {
  const work = useContext(WorkComposerContext)
  const startObjective = useWorkObjectiveCommand()
  const [query, setQuery] = useState("")
  const term = query.trim().toLocaleLowerCase()
  const objectives = work?.objectives?.filter(objective => objective.title.toLocaleLowerCase().includes(term)) ?? []
  const short = canvasSize === "small" || canvasSize === "medium"
  const createButton = startObjective && !term && <Button type="button" variant="ghost" size="sm"
        className={cn(rowClass, "nodrag nopan justify-start px-2 font-normal", canvasSize === "medium" ? "shrink-0" : "w-full")} onClick={() => {
          beforeCreate?.()
          if (!objectiveMode) startObjective()
        }}><Plus aria-hidden /> New objective</Button>
  return <div className={cn("flex min-h-0 min-w-0 flex-col", canvasSize && "flex-1")}>
    <div className={cn("nodrag nopan flex shrink-0 items-center gap-2 border-b", short ? "px-1" : "px-3")}>
      <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <Input type="search" aria-label="Search objectives" placeholder="Search objectives…" value={query}
        onChange={event => setQuery(event.target.value)}
        className={cn("min-w-0 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0 dark:bg-transparent", short ? "h-8 [@media(pointer:coarse)]:h-11" : "h-10")} />
      {canvasSize === "medium" && createButton}
    </div>
    <div className={cn("nowheel min-h-0 overflow-y-auto overscroll-contain", canvasSize && "flex-1",
      canvasSize === "medium" ? "max-h-16 px-1 [@media(pointer:coarse)]:max-h-11" : "p-1")} tabIndex={canvasSize ? 0 : undefined} role={canvasSize ? "region" : undefined} aria-label={canvasSize ? "Objectives content" : undefined}>
      {canvasSize !== "medium" && createButton}
      {work && objectives.length > 0 ? <ul aria-label="Objectives">
        {objectives.map(objective => <ObjectiveRow key={objective.id} objective={objective} work={work} canvasSize={canvasSize} />)}
      </ul> : <p role="status" className="px-2 py-2 text-sm text-muted-foreground">
        {term ? "No matching objectives." : "No active objectives."}
      </p>}
    </div>
  </div>
}
