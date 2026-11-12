import { StrictMode, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { useAiDocumentEditors } from "@/features/workspace-ai/hooks/document-bridge"
import type { AiDocumentProposal } from "@/features/workspace-ai/types"
import { Toaster } from "sonner"
import { RoadmapEditor } from "@/components/roadmap/roadmap-editor"
import { WorkspaceWindowHeaderScope } from "@/components/workspace/workspace-window-header-slots"
import { AppShellAccountMenuActionsProvider } from "@/components/app-shell/account-menu-actions-context"
import { WorkspaceAiComposer } from "@/features/workspace-ai/components/workspace-ai-composer"
import { ParticleComposer } from "@/features/workspace-particles/components/particle-composer"
import { Button } from "@/components/ui/button"
import type { ComposerContextSelection } from "@/lib/workspace/composer-context"
import { scope, section, readSection } from "./actions"
import "@/app/globals.css"

declare global {
  interface Window {
    p03DocumentProbe: { capture: () => void; applyCaptured: (proposal: AiDocumentProposal) => boolean }
  }
}
// Retain a registry callback to exercise late invocations after edits/access loss.
function BridgeProbe() {
  const editors = useAiDocumentEditors()
  const captured = useRef<(proposal: AiDocumentProposal) => boolean>(() => false)
  useEffect(() => {
    window.p03DocumentProbe = {
      capture: () => { captured.current = editors[0]?.apply ?? (() => false) },
      applyCaptured: proposal => captured.current(proposal),
    }
  }, [editors])
  return null
}

function Fixture() {
  const [saved, setSaved] = useState<typeof section | null>(null)
  const [open, setOpen] = useState(true)
  const [prompt, setPrompt] = useState("Continue the saved planning draft @[Planning evidence](document:vision)")
  const [blocked, setBlocked] = useState(false)
  const [submitted, setSubmitted] = useState(0)
  const [selected, setSelected] = useState<ComposerContextSelection[]>([{ id: "document:vision", revision: "v1", title: "Planning evidence", group: "Documents", available: true, token: "@[Planning evidence](document:vision)" }])
  useEffect(() => { void readSection().then(setSaved) }, [])
  return <AppShellAccountMenuActionsProvider><main className="mx-auto min-h-screen max-w-4xl p-4 pb-80">
    <Button onClick={async () => { if (!open) setSaved(await readSection()); setOpen(!open) }}>{open ? "Close document" : "Reopen document"}</Button>
    <Button onClick={() => setBlocked(!blocked)}>Toggle planning busy</Button>
    <output data-testid="planning-state">{JSON.stringify({ prompt, submitted, selected, blocked })}</output>
    <WorkspaceWindowHeaderScope active={open}>
      {saved && open && <RoadmapEditor sections={[saved]} sourceScope={scope} publicSlug={null} canEdit showRightRail={false} navigationMode="embedded" initialSectionId={saved.id} />}
    </WorkspaceWindowHeaderScope>
    <div className="fixed inset-x-4 bottom-4 z-20 mx-auto max-w-xl">
      <WorkspaceAiComposer sourceScope={scope}>{assistant => <ParticleComposer assistant={assistant}
        disabled={false} pending={false} error={null} saved={false} onCreate={async () => false} onRetry={() => {}}
        planner={{ active: true, focusVersion: 1, input: prompt, onInputChange: setPrompt, submit: () => {},
          context: { selected, search: async () => ({ items: [], unavailable: [] }), select: item => ({ ...item, token: `@[${item.title}](${item.id})` }),
            remove: id => setSelected(items => items.filter(item => item.id !== id)), reconcile: setSelected },
          request: { panel: <p>Saved planning conversation</p>, prompt, onChange: setPrompt, pending: blocked, inputDisabled: blocked, submitDisabled: blocked,
            submit: async () => { setSubmitted(count => count + 1) } } }} />}</WorkspaceAiComposer>
    </div><BridgeProbe /><Toaster />
  </main></AppShellAccountMenuActionsProvider>
}
createRoot(document.getElementById("root")!).render(<StrictMode><Fixture /></StrictMode>)
