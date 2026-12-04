"use client"

import dynamic from "next/dynamic"
import { WorkspacePanelLoading } from "@/components/workspace/workspace-page-loading"

export const WorkspacePeoplePanel = dynamic(
  () =>
    import("./workspace-canvas-overlay-people-panel").then(
      (module) => module.WorkspacePeopleDrawerPanel
    ),
  { loading: WorkspacePanelLoading }
)
