import { createElement, Fragment, type ReactNode } from "react"
import { PersonPresenceContext } from "@/components/people/person-presence-context"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const {
  useWorkspaceBoardOrganizationAccessStateMock,
  workspaceBoardTeamPanelMock,
  paywallOverlayMock,
} = vi.hoisted(() => ({
  useWorkspaceBoardOrganizationAccessStateMock: vi.fn(),
  workspaceBoardTeamPanelMock: vi.fn((_props: unknown) => null),
  paywallOverlayMock: vi.fn((_props: unknown) => null),
}))

vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-team-sidebar", () => ({
  useWorkspaceTeamSidebar: () => ({ section: "team", select: vi.fn() }),
  WorkspaceTeamSidebar: ({ children, settingsButton }: { children: ReactNode; settingsButton: ReactNode }) => createElement(Fragment, null, settingsButton, children),
}))

vi.mock("@/components/paywall/paywall-overlay", () => ({
  PaywallOverlay: (props: unknown) => { paywallOverlayMock(props); return null },
}))

vi.mock(
  "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-organization-access-state",
  () => ({
    useWorkspaceBoardOrganizationAccessState:
      useWorkspaceBoardOrganizationAccessStateMock,
  })
)

vi.mock(
  "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-team-panel",
  () => ({
    WorkspaceBoardTeamPanel: (props: unknown) => {
      workspaceBoardTeamPanelMock(props)
      return null
    },
  })
)

import { WorkspaceBoardTeamAccessHeaderActionContent } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-team-access-header-action"

const ROOT = process.cwd()

function readSource(relativePath: string) {
  return readFileSync(join(ROOT, relativePath), "utf8")
}

function createOrganizationAccessState(
  overrides: Record<string, unknown> = {}
) {
  return {
    loading: false,
    loadError: null,
    members: [],
    invites: [],
    requests: [],
    adminsCanInvite: false,
    staffCanManageCalendar: false,
    canInviteTeam: false,
    canManageMembers: false,
    canEditRoles: false,
    canManageSettings: false,
    hasPaidTeamAccess: true,
    inviteCapabilityMessage: null,
    refresh: vi.fn(async () => {}),
    ...overrides,
  }
}

function renderAction(
  onlineMemberIds = new Set<string>(),
  members: Parameters<typeof WorkspaceBoardTeamAccessHeaderActionContent>[0]["members"] = []
) {
  return renderToStaticMarkup(
    createElement(PersonPresenceContext.Provider, { value: {
      states: new Map(["org-1", ...members.map(member => member.userId)].map(id => [`user:${id}`, onlineMemberIds.has(id)])),
      watch: () => () => {},
    } }, createElement(WorkspaceBoardTeamAccessHeaderActionContent, {
      organizationId: "org-1",
      canInvite: false,
      members,
      invites: [],
      currentUser: {
        id: "org-1",
        name: "Bright Futures Collective",
        avatarUrl: null,
      },
      onInvitesChange: vi.fn(),
    }))
  )
}

describe("WorkspaceBoardTeamAccessHeaderAction", () => {
  beforeEach(() => {
    useWorkspaceBoardOrganizationAccessStateMock.mockReset()
    workspaceBoardTeamPanelMock.mockClear()
    paywallOverlayMock.mockClear()
  })

  it("renders the team-access pill for the canvas overlay", () => {
    useWorkspaceBoardOrganizationAccessStateMock.mockReturnValue(
      createOrganizationAccessState()
    )

    const markup = renderAction()
    const source = readSource(
      "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-team-access-header-action.tsx"
    )

    expect(markup).toContain('aria-expanded="true"')
    expect(markup).toContain("Bright Futures Collective")
    expect(markup).toContain("Bright Futures Collective: Offline")
    expect(markup).toContain("h-9")
    expect(markup).toContain("max-w-[13rem]")
    expect(markup).toContain("min-w-0")
    expect(markup).toContain("rounded-full")
    expect(markup).not.toContain("shadow-xs")
    expect(source).toContain("createPortal(<WorkspaceBoardTeamAccessHeaderActionContent")
    expect(source).not.toContain("teamAccessCollapsed")
    expect(source).not.toContain("ChevronDownIcon")
  })

  it("marks each avatar from the workspace roster and omits the Live label", () => {
    useWorkspaceBoardOrganizationAccessStateMock.mockReturnValue(createOrganizationAccessState())
    const markup = renderAction(new Set(["other"]), [
      { userId: "other", name: "Morgan", email: null, avatarUrl: null, role: "member", isOwner: false },
    ])
    expect(markup).toContain("Bright Futures Collective: Offline, Morgan: Online")
    expect(markup.match(/bg-emerald-500/g)).toHaveLength(1)
    expect(markup.match(/bg-zinc-400/g)).toHaveLength(1)
    expect(markup).not.toContain("Live")
  })

  it("shows newly loaded team members and drops removed members from the page roster", () => {
    const names = ["Maya", "Jonah", "Iris", "Dev"]
    useWorkspaceBoardOrganizationAccessStateMock.mockReturnValue(createOrganizationAccessState({
      members: [
        { id: "org-1", role: "owner" },
        ...names.map(name => ({ id: name, name, role: "member" })),
      ],
    }))
    const markup = renderAction(new Set(), [
      { userId: "former", name: "Former member", avatarUrl: null, email: null, role: "member", isOwner: false },
    ])
    expect(markup).toContain("5 members")
    const props = workspaceBoardTeamPanelMock.mock.calls[0]?.[0] as { accessPeople: Array<{ name: string }> }
    expect(props.accessPeople.map(person => person.name)).toEqual(["Bright Futures Collective", ...names])
  })

  it("keeps the same free-user pill visible and gates management inside the Team tab", () => {
    useWorkspaceBoardOrganizationAccessStateMock.mockReturnValue(
      createOrganizationAccessState({ hasPaidTeamAccess: false })
    )
    const markup = renderAction()
    expect(markup).toContain("Bright Futures Collective")
    expect(markup).toContain('aria-label="Manage access"')
    expect(markup).toContain('aria-haspopup="dialog"')
    expect(markup).toContain("rounded-full")
    expect(markup).not.toContain('data-slot="hover-card-trigger"')
    expect(workspaceBoardTeamPanelMock).not.toHaveBeenCalled()
    expect(paywallOverlayMock.mock.calls[0]?.[0]).toMatchObject({
      open: false, onOpenChange: expect.any(Function), restoreFocus: expect.any(Function),
    })
  })

  it.each([
    { loading: true, hasPaidTeamAccess: false },
    { loadError: "Unable to check access", hasPaidTeamAccess: false },
    { hasPaidTeamAccess: true, canInviteTeam: false },
  ])("does not mistake unresolved access or a paid member role for a free plan: %o", (state) => {
    useWorkspaceBoardOrganizationAccessStateMock.mockReturnValue(createOrganizationAccessState(state))
    expect(renderAction()).toContain('data-workspace-team-trigger="true"')
    expect(paywallOverlayMock).not.toHaveBeenCalled()
  })

  it("keeps loading and error state in the accessible trigger summary", () => {
    useWorkspaceBoardOrganizationAccessStateMock.mockReturnValue(
      createOrganizationAccessState({ loading: true })
    )
    expect(renderAction()).toContain("Checking team access…")
    expect(
      workspaceBoardTeamPanelMock.mock.calls[0]?.[0]
    ).toMatchObject({
      organizationAccessLoading: true,
      organizationAccessLoadError: null,
    })

    useWorkspaceBoardOrganizationAccessStateMock.mockReturnValue(
      createOrganizationAccessState({
        loadError: "Unable to load team access.",
      })
    )
    expect(renderAction()).toContain("Team access unavailable right now.")
    expect(
      workspaceBoardTeamPanelMock.mock.calls.at(-1)?.[0]
    ).toMatchObject({
      organizationAccessLoading: false,
      organizationAccessLoadError: "Unable to load team access.",
    })
  })
})
