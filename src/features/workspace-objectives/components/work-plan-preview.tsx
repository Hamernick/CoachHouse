"use client"

import { useEffect, useMemo, useState } from "react"
import X from "lucide-react/dist/esm/icons/x"
import { Button } from "@/components/ui/button"
import type { Particle } from "@/features/workspace-particles/client"
import { layoutPlanSteps } from "../lib/plan-projection"
import styles from "./work-sidebar.module.css"

type Props = {
  objective: Extract<Particle, { type: "objective" }>
  byId: ReadonlyMap<string, Particle>
  pinned: boolean
  onOpenNode: (id: string) => void
  onClose: () => void
}

export function WorkPlanPreview({ objective, byId, pinned, onOpenNode, onClose }: Props) {
  const model = useMemo(() => {
    const ids = new Set([objective.id])
    const edges = new Map<string, { id: string; source: string; target: string }>()
    for (const plan of objective.data.planning?.plans ?? []) {
      const members = plan.particleIds.filter(id => byId.has(id))
      for (const id of members) ids.add(id)
      const links = (plan.links ?? []).filter(link => ids.has(link.source) && ids.has(link.target))
      for (const link of [...links, ...members.filter(id => !links.some(link => link.target === id)).map(target => ({ source: objective.id, target }))]) {
        const id = link.source + "/" + link.target
        edges.set(id, { id, source: link.source, target: link.target })
      }
    }
    return { ids: [...ids], edges: [...edges.values()] }
  }, [objective, byId])
  const [layout, setLayout] = useState<{ model: typeof model; points: Map<string, { x: number; y: number }> } | null>(null)
  useEffect(() => {
    if (model.ids.length < 2) return
    let active = true
    void layoutPlanSteps(model.ids, model.edges).then(points => {
      if (active) setLayout({ model, points })
    }).catch(() => { /* The same nodes remain available in the list layout. */ })
    return () => { active = false }
  }, [model])
  const points = layout?.model === model ? layout.points : null
  const positions = points && Array.from(points.values())
  const width = positions && Math.max(...positions.map(point => point.x * 0.62 + 160))
  const height = positions && Math.max(...positions.map(point => point.y * 0.34 + 38))
  return <section aria-label={objective.title + " plan"} data-pinned={pinned}>
    {pinned && <Button size="icon" variant="ghost" className={styles.close} aria-label="Close plan" onClick={onClose}><X aria-hidden /></Button>}
    <div className={styles.diagram} style={width && height ? { width, height } : undefined}>
      {points && width && height && <svg aria-hidden width={width} height={height} className={styles.connections}>
        {model.edges.map(edge => {
          const a = points.get(edge.source), b = points.get(edge.target)
          if (!a || !b) return null
          const x = a.x * 0.62 + 160, y = a.y * 0.34 + 19
          const endX = b.x * 0.62, endY = b.y * 0.34 + 19
          const mid = (x + endX) / 2
          return <path key={edge.id} d={`M ${x} ${y} C ${mid} ${y}, ${mid} ${endY}, ${endX} ${endY}`} />
        })}
      </svg>}
      {model.ids.map(id => {
        const point = points?.get(id)
        const title = byId.get(id)?.title
        const style = point ? { position: "absolute" as const, left: point.x * 0.62, top: point.y * 0.34 } : undefined
        return pinned ? <Button key={id} variant="outline" size="sm" className={styles.node} style={style}
          title={title} onClick={() => onOpenNode(id)}><span>{title}</span></Button>
          : <span key={id} className={styles.node} style={style}>{title}</span>
      })}
    </div>
  </section>
}
