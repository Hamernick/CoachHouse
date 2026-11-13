import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import {
  WORKSPACE_TOOL_DEFINITIONS,
  workspaceToolMatchesQuery,
} from "@/features/workspace-tools"
import { useWorkspaceToolsController } from "@/features/workspace-tools/hooks/use-workspace-tools-controller"
import { GoogleMailPanel } from "@/features/google-mail/client"
import { GoogleCalendarPanel } from "@/features/google-calendar/components/google-calendar-panel"

vi.mock("@/features/google-calendar/hooks/use-google-calendar-controller", () => ({
  useGoogleCalendarController: () => ({
    summary: { configured: true, connected: true, enabled: true, selectedCalendars: [{ id: "primary", name: "Calendar" }] },
    pending: false, error: null, perform: vi.fn(), refresh: vi.fn(),
  }),
}))

vi.mock("@/features/google-mail/hooks/use-google-mail-controller", () => ({
  useGoogleMailController: () => ({
    mounted: false, summary: null, pending: null, error: null, record: null, draft: null,
    dirty: false, read: null, messages: [], sendUncertain: false,
  }),
}))

const ROOT = process.cwd()

function readSource(relativePath: string) {
  return readFileSync(join(ROOT, relativePath), "utf8")
}

describe("workspace-tools feature contract", () => {
  it("keeps Calendar settings accessible when sync is already enabled", () => {
    const markup = renderToStaticMarkup(createElement(GoogleCalendarPanel))
    expect(markup).toContain('aria-label="Manage Google Calendar"')
    expect(markup).toContain('aria-label="Google Calendar sync"')
    expect(markup).toContain('aria-checked="true"')
    expect(markup).toContain("Sync on")
  })
  it("keeps unreleased Stripe hidden while offering Gmail, Calendar and Drive", () => {
    expect(WORKSPACE_TOOL_DEFINITIONS.map((tool) => tool.id)).toEqual([
      "google-mail",
      "google-calendar",
      "google-drive",
    ])
    expect(
      WORKSPACE_TOOL_DEFINITIONS.filter((tool) =>
        workspaceToolMatchesQuery(tool, "payments")
      ).map((tool) => tool.id)
    ).toEqual([])
    expect(
      WORKSPACE_TOOL_DEFINITIONS.filter((tool) =>
        workspaceToolMatchesQuery(tool, "docs")
      ).map((tool) => tool.id)
    ).toEqual(["google-drive"])
    expect(
      WORKSPACE_TOOL_DEFINITIONS.filter((tool) =>
        workspaceToolMatchesQuery(tool, "calendar")
      ).map((tool) => tool.id)
    ).toEqual(["google-calendar"])
  })

  it("finds Gmail independently of Calendar and Drive", () => {
    expect(WORKSPACE_TOOL_DEFINITIONS.filter(tool => workspaceToolMatchesQuery(tool, "email")).map(tool => tool.id)).toEqual(["google-mail"])
    expect(WORKSPACE_TOOL_DEFINITIONS.filter(tool => workspaceToolMatchesQuery(tool, "drafts")).map(tool => tool.id)).toEqual(["google-mail"])
  })

  it("keeps Gmail controls unavailable before hydration and does not expose private email content", () => {
    const markup = renderToStaticMarkup(createElement(GoogleMailPanel))
    expect(markup).toContain("Loading…")
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Open Gmail<\/button>/)
    expect(markup).not.toContain("Send reviewed email")
    expect(markup).not.toContain('name="message"')
  })

  it.each([
    [true, false, false, "google-drive"],
    [false, true, false, "google-calendar"],
    [false, false, true, "google-mail"],
    [true, true, true, "google-mail,google-calendar,google-drive"],
    [false, false, false, ""],
  ] as const)("classifies connector state independently (%s/%s/%s)", (drive, calendar, mail, installed) => {
    function Probe() {
      const tools = useWorkspaceToolsController({ stripeConnection: { state: "not_configured" } }, drive, calendar, mail)
      return createElement("div", { "data-installed": tools.installedTools.map(tool => tool.id).join(",") })
    }
    expect(renderToStaticMarkup(createElement(Probe))).toContain(`data-installed="${installed}"`)
  })

  it("reuses the authorized Finance Stripe owner", () => {
    const rowSource = readSource(
      "src/features/workspace-tools/components/workspace-tool-row.tsx"
    )
    const stripeSource = readSource(
      "src/features/workspace-finance/components/workspace-finance-stripe-connection.tsx"
    )

    expect(rowSource).toContain("WorkspaceFinanceStripeConnection")
    expect(rowSource).toContain('tool.id === "stripe"')
    expect(rowSource).toContain("router.refresh()")
    expect(stripeSource).toContain(
      '"/api/account/finance-connections/stripe/sync"'
    )
    expect(stripeSource).toContain(
      'action="/api/account/finance-connections/stripe/start"'
    )
    expect(stripeSource).toContain("siStripe.path")
  })

  it("owns the Google Drive connection UI without Documents file selection", () => {
    const rowSource = readSource(
      "src/features/workspace-tools/components/workspace-tool-row.tsx"
    )
    const connectionSource = readSource(
      "src/features/workspace-tools/components/google-drive-connection.tsx"
    )
    const panelSource = readSource(
      "src/features/workspace-tools/components/workspace-tools-panel.tsx"
    )

    expect(rowSource).toContain("GoogleDriveConnection")
    expect(rowSource).toContain("WorkspaceToolBrandIcon")
    expect(connectionSource).toContain(
      '"/api/integrations/google-drive/connection"'
    )
    expect(connectionSource).toContain(
      '"/api/integrations/google-drive/connect"'
    )
    expect(connectionSource).toContain(
      '"/api/integrations/google-drive/disconnect"'
    )
    expect(connectionSource).toContain("Disconnect Google Drive?")
    expect(connectionSource).toContain('aria-label="Google Drive connection"')
    expect(connectionSource).toContain("checked={connected}")
    expect(connectionSource).toContain("onCheckedChange")
    expect(connectionSource).toContain("onCloseAutoFocus")
    expect(connectionSource).toContain("connectionControlRef.current?.focus()")
    expect(connectionSource).not.toContain("Disconnect…")
    expect(connectionSource).toContain("/workspace?drawer=tools")
    expect(connectionSource).toContain("googleDriveErrorTitle")
    expect(connectionSource).toContain("<Alert")
    expect(connectionSource).toContain("Try Again")
    expect(connectionSource).toContain("rounded-2xl")
    expect(connectionSource).toContain("workspace-tools:google-drive-error")
    expect(connectionSource).not.toContain("picker-token")
    expect(panelSource).not.toContain('type="search"')
    expect(panelSource).not.toContain("Clear search")
    expect(panelSource).toContain('ownerId: "workspace-tools:panel"')
  })
})
