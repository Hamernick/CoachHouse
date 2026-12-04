"use client"

import LockKeyholeIcon from "lucide-react/dist/esm/icons/lock-keyhole"

import type { ReactNode } from "react"
import ClipboardListIcon from "lucide-react/dist/esm/icons/clipboard-list"

import { WorkspaceNodeFrameHeader } from "@/components/workspace/workspace-node-frame"
import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"
import { useParticleSurface } from "./particle-surface"
import styles from "./particle-sizing.module.css"

export function ParticleFormHeader({ count, hideTitle = false, title = "Form", actions }: {
  hideTitle?: boolean
  count: number
  title?: string
  actions: ReactNode
}) {
  const surface = useParticleSurface()
  const countLabel = `${count} ${count === 1 ? "question" : "questions"}`
  const visibility = <span {...surface()} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
    <LockKeyholeIcon aria-hidden className="size-3 shrink-0" />Private draft
  </span>
  if (hideTitle) return (
    <WorkspaceNodeFrameHeader {...surface()} className="workspace-card-drag-handle flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1">
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <ClipboardListIcon aria-hidden className="size-4 shrink-0" />{countLabel}
      </span>
      {visibility}
      <div className={styles.formActions}>{actions}</div>
    </WorkspaceNodeFrameHeader>
  )
  return (
    <WorkspaceNodeFrameHeader {...surface()} className="workspace-card-drag-handle cursor-grab flex-col gap-0.5 px-3 pt-1 pb-2 active:cursor-grabbing">
      <div className={styles.formHeader}>
        <span data-particle-header-icon="true" className="flex size-5 shrink-0 items-center justify-center" aria-hidden><ClipboardListIcon className="size-4" /></span>
        <h3 {...surface()} className={`${WORKSPACE_PARTICLE_CHROME.title} min-w-0 flex-1`} title={title}>{title}</h3>
        <div className={styles.formActions}>{actions}</div>
      </div>
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
        <span {...surface()} className="text-muted-foreground text-xs tabular-nums">{countLabel}</span>
        {visibility}
      </div>
    </WorkspaceNodeFrameHeader>
  )
}
