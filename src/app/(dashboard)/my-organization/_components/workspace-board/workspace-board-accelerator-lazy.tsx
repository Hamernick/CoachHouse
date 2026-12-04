"use client"

import dynamic from "next/dynamic"
import type { ComponentProps } from "react"

import { Skeleton } from "@/components/ui/skeleton"

type WorkspaceAcceleratorCardPanelProps = ComponentProps<
  typeof import("@/features/workspace-accelerator-card").WorkspaceAcceleratorCardPanelComponent
>

type WorkspaceAcceleratorHeaderPickerProps = ComponentProps<
  typeof import("@/features/workspace-accelerator-card").WorkspaceAcceleratorHeaderPickerComponent
>

function WorkspaceBoardAcceleratorCardPanelFallback() {
  return (
    <div className="flex min-h-[28rem] flex-1 flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-8 w-40 rounded-full" />
        <Skeleton className="h-8 w-24 rounded-full" />
      </div>
      <Skeleton className="h-24 w-full rounded-2xl" />
      <div className="grid gap-3">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-2xl" />
      </div>
    </div>
  )
}

function WorkspaceBoardAcceleratorHeaderPickerFallback() {
  return <Skeleton className="h-8 w-[196px] rounded-xl" />
}

export const WorkspaceBoardLazyAcceleratorCardPanel =
  dynamic<WorkspaceAcceleratorCardPanelProps>(
    () => import("@/features/workspace-accelerator-card").then((mod) => mod.WorkspaceAcceleratorCardPanelComponent),
    {
      loading: () => <WorkspaceBoardAcceleratorCardPanelFallback />,
    },
  )

export const WorkspaceBoardLazyAcceleratorHeaderPicker =
  dynamic<WorkspaceAcceleratorHeaderPickerProps>(
    () => import("@/features/workspace-accelerator-card").then((mod) => mod.WorkspaceAcceleratorHeaderPickerComponent),
    {
      loading: () => <WorkspaceBoardAcceleratorHeaderPickerFallback />,
    },
  )
