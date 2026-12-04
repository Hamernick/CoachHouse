"use client"

import type { WorkspaceMemberPresence } from "@/hooks/workspace-member-presence"
import { memo } from "react"
import { useWorkspaceSupportMode } from "@/features/organization-workspace-support/client"

import { RealtimeCursors } from "@/components/realtime-cursors"

export const WorkspaceRealtimeCursorsOverlay = memo(function WorkspaceRealtimeCursorsOverlay({
  roomName,
  username,
  suspendPublishing,
  memberPresence,
}: {
  roomName: string
  username: string
  suspendPublishing?: boolean
  memberPresence?: WorkspaceMemberPresence
}) {
  const supportAccess = useWorkspaceSupportMode()
  return (
    <RealtimeCursors
      roomName={roomName}
      username={username}
      memberPresence={memberPresence}
      showStatusBanner={false}
      suspendPublishing={suspendPublishing || supportAccess}
    />
  )
})

WorkspaceRealtimeCursorsOverlay.displayName = "WorkspaceRealtimeCursorsOverlay"
