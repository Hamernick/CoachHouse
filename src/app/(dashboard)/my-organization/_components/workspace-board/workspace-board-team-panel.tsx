"use client"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { PersonPopoverContent } from "@/components/people/person-popover"
import { Popover, PopoverClose, PopoverTrigger } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"
import dynamic from "next/dynamic"
import { useRef, useState } from "react"
import type { OrgPersonWithImage } from "@/components/people/supporters-showcase"
import { findWorkspaceTeamContact, type WorkspaceAccessPerson } from "./workspace-board-team-access"
import { Badge } from "@/components/ui/badge"

import type { WorkspaceBoardOrganizationAccessSnapshot } from "./workspace-board-organization-access-state"
import { formatRemaining } from "./workspace-board-invite-sheet-helpers"
import type {
  WorkspaceCollaborationInvite,
} from "./workspace-board-types"

const WorkspaceTeamProfile = dynamic(() => import("./workspace-team-profile"))

function toInitials(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]!.slice(0, 1)}${parts.at(-1)!.slice(0, 1)}`.toUpperCase()
}

function TeamProfileRow({ person, contacts, inviteDetail, onOpenProfile }: {
  person: WorkspaceAccessPerson
  contacts: OrgPersonWithImage[]
  inviteDetail?: string
  onOpenProfile: (person: WorkspaceAccessPerson, trigger: HTMLButtonElement) => void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const requestedProfile = useRef(false)
  const contact = open ? findWorkspaceTeamContact(person, contacts) : null

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button ref={trigger} type="button" variant="ghost"
          className="border-border/50 bg-background/40 flex h-auto w-full items-center justify-start gap-3 rounded-lg border px-2.5 py-2 text-left">
          <Avatar presenceKey={`user:${person.id}`} className="border-border/50 size-8 border">
            {person.avatarUrl && <AvatarImage src={person.avatarUrl} alt={person.name} />}
            <AvatarFallback className="text-[10px] font-semibold">{toInitials(person.name)}</AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{person.name}</span>
            <span className="text-muted-foreground block truncate text-xs">{inviteDetail ?? person.subtitle}</span>
          </span>
          {inviteDetail && <Badge variant="secondary" className="rounded-full">Invited</Badge>}
        </Button>
      </PopoverTrigger>
      <PersonPopoverContent name={contact?.name || person.name} image={contact?.displayImage || contact?.image || person.avatarUrl}
        subtitle={contact?.title || person.subtitle} presenceKey={`user:${person.id}`}
        onCloseAutoFocus={event => {
          if (!requestedProfile.current || !trigger.current) return
          requestedProfile.current = false
          event.preventDefault()
          onOpenProfile(person, trigger.current)
        }}>
        <PopoverClose asChild>
          <Button type="button" variant="ghost" size="sm" className="w-full justify-start rounded-lg"
            onClick={() => { requestedProfile.current = true }}>View full profile</Button>
        </PopoverClose>
      </PersonPopoverContent>
    </Popover>
  )
}

export function WorkspaceBoardTeamPanel({
  accessPeople,
  contacts,
  canEditContacts,
  activeInviteRows,
  activeInviteCount,
  pendingTeamAccessCount,
  pendingTeamInvites,
  pendingAccessRequests,
  organizationAccessLoading,
  organizationAccessLoadError,
}: {
  contacts: OrgPersonWithImage[]
  canEditContacts: boolean
  accessPeople: WorkspaceAccessPerson[]
  activeInviteRows: WorkspaceCollaborationInvite[]
  activeInviteCount: number
  pendingTeamAccessCount: number
  pendingTeamInvites: WorkspaceBoardOrganizationAccessSnapshot["invites"]
  pendingAccessRequests: WorkspaceBoardOrganizationAccessSnapshot["requests"]
  organizationAccessLoading: boolean
  organizationAccessLoadError: string | null
}) {
  const [selected, setSelected] = useState<WorkspaceAccessPerson | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  function openProfile(person: WorkspaceAccessPerson, button: HTMLButtonElement) {
    opener.current = button
    setSelected(person)
  }
  function closeProfile() {
    setSelected(null)
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
  }
  return (
    <>
      {selected && <WorkspaceTeamProfile key={selected.id} person={selected} contacts={contacts} canEdit={canEditContacts} onClose={closeProfile} />}
      {organizationAccessLoading ? (
        <div className="border-border/60 bg-muted/30 text-muted-foreground border-b px-3 py-2 text-xs">
          Checking pending team access…
        </div>
      ) : null}
      {organizationAccessLoadError ? (
        <div className="border-b border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          Team access could not be refreshed. {organizationAccessLoadError}
        </div>
      ) : null}

      <div className="space-y-1 p-2">
        {accessPeople.map(person => (
          <TeamProfileRow key={person.id} person={person} contacts={contacts} onOpenProfile={openProfile} />
        ))}

        {activeInviteRows.length > 0 ? (
          <>
            <div className="px-1 pt-2">
              <p className="text-muted-foreground text-xs font-medium">
                Active invites
              </p>
            </div>
            {activeInviteRows.map(invite => (
              <TeamProfileRow key={invite.id} contacts={contacts} onOpenProfile={openProfile}
                inviteDetail={`Temporary access · ${formatRemaining(invite.expiresAt)}`}
                person={{
                  id: invite.userId,
                  name: invite.userName?.trim() || invite.userEmail || "Temporary collaborator",
                  email: invite.userEmail,
                  avatarUrl: null,
                  subtitle: "Temporary collaborator",
                }} />
            ))}
          </>
        ) : null}

        {pendingTeamInvites.length > 0 || pendingAccessRequests.length > 0 ? (
          <>
            <div className="px-1 pt-2">
              <p className="text-muted-foreground text-xs font-medium">
                Pending team access
              </p>
            </div>
            {pendingTeamInvites.map((invite) => (
              <div
                key={invite.id}
                className="border-border/50 bg-background/40 flex h-auto w-full justify-start text-left items-center justify-between gap-3 rounded-lg border px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{invite.email}</p>
                  <p className="text-muted-foreground truncate text-xs">
                    Email invite · expires {formatRemaining(invite.expiresAt)}
                  </p>
                </div>
                <Badge variant="outline" className="rounded-full">
                  Pending
                </Badge>
              </div>
            ))}
            {pendingAccessRequests.map((request) => (
              <div
                key={request.id}
                className="border-border/50 bg-background/40 flex h-auto w-full justify-start text-left items-center justify-between gap-3 rounded-lg border px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {request.inviteeName?.trim() || request.inviteeEmail}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">
                    Existing account request · expires{" "}
                    {formatRemaining(request.expiresAt)}
                  </p>
                </div>
                <Badge variant="outline" className="rounded-full">
                  Pending
                </Badge>
              </div>
            ))}
          </>
        ) : null}
      </div>

      <div className="border-border/60 flex items-center justify-between gap-2 border-t px-3 py-2.5">
        <div className="text-muted-foreground text-xs">
          <span className="tabular-nums">{activeInviteCount}</span> active{" "}
          {activeInviteCount === 1 ? "invite" : "invites"}
          {pendingTeamAccessCount > 0 ? (
            <>
              {" "}
              · <span className="tabular-nums">
                {pendingTeamAccessCount}
              </span>{" "}
              pending team {pendingTeamAccessCount === 1 ? "item" : "items"}
            </>
          ) : null}
        </div>
      </div>
    </>
  )
}
