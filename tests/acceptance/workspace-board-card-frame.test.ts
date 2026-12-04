import { readFileSync } from "node:fs"
import { join } from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { WorkspaceBoardCardFrame } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-card-frame"
import { WorkspaceBoardNodeCardShell } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node-card-shell"
import { WorkspaceBoardOrganizationCardShell } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-organization-card-shell"
import {
  FRAME_ROOT_CLASS_NAME,
  Frame,
  FrameBody,
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/ui/frame"
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}))

const ROOT = process.cwd()

function readSource(relativePath: string) {
  return readFileSync(join(ROOT, relativePath), "utf8")
}

describe("workspace board card frame", () => {
  it("keeps the Frame primitive slim and defines explicit header, body, and footer slots", () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        Frame,
        null,
        React.createElement(
          FramePanel,
          null,
          React.createElement(
            FrameHeader,
            null,
            React.createElement(FrameTitle, null, "Title")
          ),
          React.createElement(FrameBody, null, "Main content"),
          React.createElement(
            FrameFooter,
            null,
            React.createElement("button", null, "Run action")
          )
        )
      )
    )

    expect(markup).toContain('data-slot="frame"')
    expect(markup).toContain('data-slot="frame-panel-header"')
    expect(markup).toContain('data-slot="frame-panel-title"')
    expect(markup).toContain(
      "text-foreground truncate text-lg font-semibold tracking-tight"
    )
    expect(markup).toContain('data-slot="frame-panel-content"')
    expect(markup).toContain('data-slot="frame-panel-footer"')
    expect(markup.indexOf('data-slot="frame-panel-header"')).toBeLessThan(
      markup.indexOf('data-slot="frame-panel-content"')
    )
    expect(markup.indexOf('data-slot="frame-panel-content"')).toBeLessThan(
      markup.indexOf('data-slot="frame-panel-footer"')
    )
    expect(FRAME_ROOT_CLASS_NAME).toContain("bg-muted p-1 h-auto shadow-none")
    expect(FRAME_ROOT_CLASS_NAME).toContain(
      "border-border/70 border rounded-[24px]"
    )
    expect(FRAME_ROOT_CLASS_NAME).not.toContain("rounded-2xl bg-muted/72 p-1")
    expect(FRAME_ROOT_CLASS_NAME).not.toContain("rounded-[2rem] p-3 shadow-sm")
    expect(FRAME_ROOT_CLASS_NAME).not.toContain("max-w-[42rem]")
  })

  it("renders the shared workspace card shell with Frame primitives", () => {
    const cardProps = {
      cardId: "brand-kit",
      title: "Brand kit",
      subtitle: "Voice and assets",
      size: "md",
      presentationMode: false,
      onSizeChange: vi.fn(),
      fullHref: "/workspace/brand-kit",
      canEdit: true,
      footer: React.createElement("button", null, "Run action"),
      children: React.createElement("div", null, "Brand kit body"),
    } satisfies React.ComponentProps<typeof WorkspaceBoardCardFrame>
    const markup = renderToStaticMarkup(
      React.createElement(WorkspaceBoardCardFrame, cardProps)
    )

    expect(markup).toContain('data-workspace-card="brand-kit"')
    expect(markup).toContain('data-slot="frame"')
    expect(markup).toContain("bg-muted p-1")
    expect(markup).toContain("shadow-none")
    expect(markup).toContain('data-slot="frame-panel"')
    expect(markup).toContain('data-slot="frame-panel-header"')
    expect(markup).toContain('data-slot="frame-panel-title"')
    expect(markup).toContain('data-slot="frame-panel-content"')
    expect(markup).toContain('data-slot="frame-panel-footer"')
    expect(markup.indexOf('data-slot="frame-panel-header"')).toBeLessThan(
      markup.indexOf('data-slot="frame-panel-content"')
    )
    expect(markup.indexOf('data-slot="frame-panel-content"')).toBeLessThan(
      markup.indexOf('data-slot="frame-panel-footer"')
    )
    expect(markup).toContain("bg-card")
    expect(markup).not.toContain("bg-card/95")
    expect(markup).not.toContain('data-slot="card"')
    expect(markup).not.toContain('data-slot="card-content"')
  })

  it("renders the programs node through the card-style node anatomy", () => {
    const source = readSource(
      "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node-card-resolved-renderer.tsx"
    )
    const programsRendererSource = readSource(
      "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node-card-programs-renderer.tsx"
    )
    const shellSource = readSource(
      "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node-card-shell.tsx"
    )
    const cardProps = {
      cardId: "programs",
      title: "Programs",
      subtitle: "Offers and services",
      hideSubtitle: true,
      size: "md",
      presentationMode: false,
      fullHref: "/workspace/programs",
      canEdit: true,
      headerAction: React.createElement("button", null, "Add"),
      contentSurface: "plain",
      children: React.createElement("div", null, "Programs body"),
    } satisfies React.ComponentProps<typeof WorkspaceBoardNodeCardShell>
    const markup = renderToStaticMarkup(
      React.createElement(WorkspaceBoardNodeCardShell, cardProps)
    )

    expect(markup).toContain('data-workspace-card="programs"')
    expect(markup).toContain('data-slot="card"')
    expect(markup).toContain('data-slot="card-header"')
    expect(markup).toContain('data-slot="card-title"')
    expect(markup).toContain('data-slot="card-content"')
    expect(markup).not.toContain('data-slot="card-footer"')
    expect(markup).toContain("px-3 pb-3")
    expect(markup).toContain(
      "relative -mt-1 flex flex-col gap-2 px-3 pt-0 pb-2"
    )
    expect(markup).toContain("flex w-full justify-between gap-2")
    expect(markup).toContain(
      "nodrag nopan ml-auto flex shrink-0 items-center gap-1"
    )
    expect(markup).toContain(
      "border-border/60 bg-muted relative w-full max-w-[42rem] rounded-[2rem] shadow-sm"
    )
    expect(markup).toContain("p-3")
    expect(markup).toContain("mx-0 p-0")
    expect(markup).not.toContain(
      "bg-background border-border/60 mx-3 rounded-[1.45rem] border p-3"
    )
    expect(markup.indexOf('data-slot="card-header"')).toBeLessThan(
      markup.indexOf('data-slot="card-content"')
    )
    expect(markup).toContain("Programs")
    expect(markup).toContain("Programs body")
    expect(markup).not.toContain('data-slot="frame"')
    expect(markup).not.toContain('data-slot="frame-panel"')
    expect(markup).not.toContain('data-slot="frame-panel-title"')
    expect(source).toContain('if (cardId === "programs")')
    expect(source).toContain("<WorkspaceBoardProgramsNodeCard")
    expect(programsRendererSource).toContain("<WorkspaceBoardNodeCardShell")
    expect(programsRendererSource).toContain('contentSurface="plain"')
    expect(shellSource).toContain('contentSurface = "default"')
    expect(shellSource).toContain('shellInsetClassName = "p-3"')
    expect(shellSource).toContain("shellInsetClassName?: string")
    expect(shellSource).toContain("shellClassName?: string")
    expect(shellSource).toContain("shellClassName")
    expect(shellSource).toContain(
      'contentSurface === "plain" ? "px-3" : "px-0"'
    )
    expect(shellSource).toContain(
      'contentSurface === "plain" || !footer ? "pb-3" : "pb-0"'
    )
    expect(shellSource).toContain('? "mx-0 p-0"')
    expect(shellSource).toContain(
      "compact ? WorkspaceNodeFrameBody : CardContent"
    )
    expect(shellSource).toContain(
      "compact ? WorkspaceNodeFrameFooter : CardFooter"
    )
    expect(shellSource).toContain("gap-3 px-3 py-3")
    expect(shellSource).toContain("footerClassName?: string")
    expect(shellSource).toContain("footerClassName")
    expect(shellSource).not.toContain("gap-3 px-4 pt-4 pb-1")
  })

  it("renders the organization overview shell through the card-style node anatomy", () => {
    const cardProps = {
      title: "Organization",
      subtitle: "Profile",
      size: "md",
      presentationMode: false,
      fullHref: "/workspace/profile",
      canEdit: true,
      children: React.createElement("div", null, "Organization body"),
    } satisfies React.ComponentProps<typeof WorkspaceBoardOrganizationCardShell>
    const markup = renderToStaticMarkup(
      React.createElement(WorkspaceBoardOrganizationCardShell, cardProps)
    )

    expect(markup).toContain('data-workspace-card="organization-overview"')
    expect(markup).toContain('data-workspace-node-part="root"')
    expect(markup).toContain('data-workspace-node-part="header"')
    expect(markup).toContain('data-workspace-node-part="body"')
    expect(markup).not.toContain('data-workspace-node-part="footer"')
    expect(markup).not.toContain("Profile")
    expect(markup.indexOf('data-workspace-node-part="header"')).toBeLessThan(
      markup.indexOf('data-workspace-node-part="body"')
    )
    expect(markup).toContain("Organization")
    expect(markup).toContain("Organization body")
    expect(markup).not.toContain('data-slot="frame"')
    expect(markup).not.toContain('data-slot="frame-panel"')
    expect(markup).not.toContain('data-slot="frame-panel-title"')
  })

})
