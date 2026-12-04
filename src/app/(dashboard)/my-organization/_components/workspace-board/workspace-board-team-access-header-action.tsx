"use client"

import { useContext, useEffect, useId, useMemo, useRef, useState } from "react"

import { PersonPresenceContext } from "@/components/people/person-presence-context"
import type { OrgPersonWithImage } from "@/components/people/supporters-showcase"
import Settings from "lucide-react/dist/esm/icons/settings"
import { PaywallOverlay } from "@/components/paywall/paywall-overlay"
import { createPortal } from "react-dom"
import { CanvasTeamAccessHost } from "@/components/workspace/workspace-canvas-account-actions"
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { WorkspaceTeamSidebar, useWorkspaceTeamSidebar } from "./workspace-team-sidebar"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import { WORKSPACE_TUTORIAL_INVERSE_TOOLTIP_CLASSNAME } from "@/components/workspace/workspace-tutorial-theme"

import { useWorkspaceBoardOrganizationAccessState } from "./workspace-board-organization-access-state"
import { WorkspaceBoardInviteSheet } from "./workspace-board-invite-sheet"
import { WorkspaceBoardTeamPanel } from "./workspace-board-team-panel"
import {
  buildWorkspaceAccessPeople,
  countActiveWorkspaceInvites,
  countPendingWorkspaceTeamAccess,
  listPendingWorkspaceAccessRequests,
  listPendingWorkspaceTeamInvites,
  resolveWorkspaceTeamAccessSummary,
} from "./workspace-board-team-access"
import type {
  WorkspaceCollaborationInvite,
  WorkspaceMemberOption,
} from "./workspace-board-types"
import { WorkspaceTutorialCallout } from "./workspace-tutorial-callout"

type WorkspaceBoardTeamAccessHeaderActionProps = {
  organizationId: string
  canInvite: boolean
  members: WorkspaceMemberOption[]
  contacts?: OrgPersonWithImage[]
  canEditContacts?: boolean
  invites: WorkspaceCollaborationInvite[]
  currentUser: {
    id: string
    name: string
    avatarUrl: string | null
  }
  tutorialCallout?: {
    title: string
    instruction: string
  } | null
  onInvitesChange: (nextInvites: WorkspaceCollaborationInvite[]) => void
}

function toInitials(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]!.slice(0, 1)}${parts.at(-1)!.slice(0, 1)}`.toUpperCase()
}

export function WorkspaceBoardTeamAccessHeaderActionContent({
  organizationId,
  canInvite,
  members,
  contacts = [],
  canEditContacts = false,
  invites,
  currentUser,
  tutorialCallout,
  onInvitesChange,
}: WorkspaceBoardTeamAccessHeaderActionProps) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const sidebar = useWorkspaceTeamSidebar()
  const organizationAccessState = useWorkspaceBoardOrganizationAccessState({ organizationId, teamOpen: sidebar?.section === "team" })
  const sidebarId = useId()
  const settingsTrigger = useRef<HTMLButtonElement>(null)
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const requiresUpgrade =
    !organizationAccessState.loading &&
    !organizationAccessState.loadError &&
    !organizationAccessState.hasPaidTeamAccess

  useEffect(() => {
    setNowMs(Date.now())
    const timer = globalThis.setInterval(() => setNowMs(Date.now()), 60_000)
    return () => globalThis.clearInterval(timer)
  }, [])

  const activeInviteCount = countActiveWorkspaceInvites(invites, nowMs)
  const pendingTeamInvites = useMemo(
    () =>
      listPendingWorkspaceTeamInvites(
        organizationAccessState.invites,
        nowMs
      ).slice(0, 4),
    [nowMs, organizationAccessState.invites]
  )
  const pendingAccessRequests = useMemo(
    () =>
      listPendingWorkspaceAccessRequests(
        organizationAccessState.requests,
        nowMs
      ).slice(0, 4),
    [nowMs, organizationAccessState.requests]
  )
  const pendingTeamAccessCount = countPendingWorkspaceTeamAccess({
    invites: organizationAccessState.invites,
    requests: organizationAccessState.requests,
    nowMs,
  })
  const roster = useMemo<WorkspaceMemberOption[]>(() => {
    if (!organizationAccessState.members.length) return members
    const seedById = new Map(members.map(member => [member.userId, member]))
    return organizationAccessState.members.map(member => ({
      userId: member.id,
      name: member.name ?? seedById.get(member.id)?.name ?? null,
      avatarUrl: member.avatarUrl ?? seedById.get(member.id)?.avatarUrl ?? null,
      email: member.email,
      role: member.role,
      isOwner: member.role === "owner",
    }))
  }, [members, organizationAccessState.members])
  const accessPeople = useMemo(
    () => buildWorkspaceAccessPeople({ currentUser, members: roster }),
    [currentUser, roster]
  )
  const activeInviteRows = useMemo(
    () =>
      invites
        .filter((invite) => {
          if (invite.revokedAt) return false
          const expiresAt = new Date(invite.expiresAt).getTime()
          return Number.isFinite(expiresAt) && expiresAt > nowMs
        })
        .slice(0, 6),
    [invites, nowMs]
  )
  const visiblePeople = accessPeople.slice(0, 4)
  const extraPeopleCount = Math.max(
    0,
    accessPeople.length - visiblePeople.length
  )
  const presence = useContext(PersonPresenceContext)
  const presenceLabel = (id: string) => {
    const online = presence?.states?.get(`user:${id}`)
    return online === undefined ? "Status unavailable" : online ? "Online" : "Offline"
  }
  const summaryText = resolveWorkspaceTeamAccessSummary({
    accessPeopleCount: accessPeople.length,
    activeInviteCount,
    pendingTeamAccessCount,
    organizationAccessLoading: organizationAccessState.loading,
    organizationAccessError: Boolean(organizationAccessState.loadError),
  })

  const trigger = (
    <Button
      data-workspace-team-trigger
      ref={triggerRef}
      onClick={() => sidebar?.select(sidebar.section ? null : "team")}
      aria-expanded={Boolean(sidebar?.section)}
      aria-controls={sidebar?.section ? sidebarId : undefined}
      data-setup-guide-tab={sidebar?.section ? undefined : "people"}
      type="button"
      variant="ghost"
      size="sm"
      className="canvas-glass canvas-planning-material h-9 [@media(pointer:coarse)]:min-h-11 max-w-[13rem] min-w-0 rounded-full border p-1 text-left transition-colors"
      aria-label={`Team access. ${summaryText}.`}
      aria-description={visiblePeople.map(person => `${person.name}: ${presenceLabel(person.id)}`).join(", ")}
    >
      <AvatarGroup data-team-avatars>
        {visiblePeople.map(person => (
          <Avatar presenceKey={`user:${person.id}`} key={person.id} className="border-card size-7 overflow-visible border-2"
            aria-label={person.name} title={`${person.name} · ${person.subtitle} · ${presenceLabel(person.id)}`}>
            {person.avatarUrl && <AvatarImage className="rounded-full object-cover" src={person.avatarUrl} alt={person.name} />}
            <AvatarFallback className="text-[10px] font-semibold">{toInitials(person.name)}</AvatarFallback>
          </Avatar>
        ))}
        {extraPeopleCount > 0 && <AvatarGroupCount>+{extraPeopleCount}</AvatarGroupCount>}
      </AvatarGroup>
    </Button>
  )

  return (
    <>
      {tutorialCallout ? (
        <Tooltip open>
          <TooltipTrigger asChild>
            {trigger}
          </TooltipTrigger>
          <WorkspaceTutorialCallout
            calloutId="workspace-board-team-access-header-action:callout"
            title={tutorialCallout.title}
            instruction={tutorialCallout.instruction}
            side="bottom"
            align="end"
            sideOffset={8}
            tooltipContentClassName={
              WORKSPACE_TUTORIAL_INVERSE_TOOLTIP_CLASSNAME
            }
          />
        </Tooltip>
      ) : trigger}

      <WorkspaceTeamSidebar id={sidebarId} trigger={triggerRef} settingsButton={
        <Button ref={settingsTrigger} type="button" data-manage-workspace-access variant="ghost" size="icon"
          className="size-8 rounded-full [@media(pointer:coarse)]:size-11" aria-label="Manage access" title="Manage access"
          aria-haspopup={requiresUpgrade ? "dialog" : undefined} disabled={organizationAccessState.loading || Boolean(organizationAccessState.loadError)}
          onClick={() => requiresUpgrade ? setUpgradeOpen(true) : sidebar?.select("access")}><Settings aria-hidden /></Button>
      } accessView={
        <WorkspaceBoardInviteSheet key={sidebar?.inviteRequest?.workspace.id ?? (sidebar?.inviteRequest ? "default" : "manage")}
          embedded open manageAccess={!sidebar?.inviteRequest}
          workspaceName={sidebar?.inviteRequest?.workspace.name}
          initialAccessLevel={sidebar?.inviteRequest ? "editor" : "viewer"}
          canInvite={canInvite} members={roster} invites={invites} onInvitesChange={onInvitesChange}
          organizationAccessState={organizationAccessState}
          onOpenChange={open => { if (!open) sidebar?.select("team") }} />
      }>
        {requiresUpgrade ? <p className="p-3 text-sm text-muted-foreground">Team access requires an Organization plan.</p> : <WorkspaceBoardTeamPanel
          accessPeople={accessPeople}
          contacts={contacts}
          canEditContacts={canEditContacts}
          activeInviteRows={activeInviteRows}
          activeInviteCount={activeInviteCount}
          pendingTeamAccessCount={pendingTeamAccessCount}
          pendingTeamInvites={pendingTeamInvites}
          pendingAccessRequests={pendingAccessRequests}
          organizationAccessLoading={organizationAccessState.loading}
          organizationAccessLoadError={organizationAccessState.loadError}
        />}
      </WorkspaceTeamSidebar>
      {requiresUpgrade && <PaywallOverlay open={upgradeOpen} onOpenChange={setUpgradeOpen}
        restoreFocus={() => settingsTrigger.current?.focus({ preventScroll: true })} />}
    </>
  )
}

export function WorkspaceBoardTeamAccessHeaderAction(
  props: WorkspaceBoardTeamAccessHeaderActionProps
) {
  const host = useContext(CanvasTeamAccessHost)
  return (
    <>
      {host && createPortal(<WorkspaceBoardTeamAccessHeaderActionContent {...props} />, host)}
    </>
  )
}
