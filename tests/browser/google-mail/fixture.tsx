import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { WorkspaceToolsPanel } from "@/features/workspace-tools/components/workspace-tools-panel"
import "../../../src/app/globals.css"

createRoot(document.getElementById("root")!).render(<StrictMode><main className="mx-auto min-h-dvh w-full max-w-3xl bg-background py-4 text-foreground"><h1 className="px-4 text-lg font-medium">Workspace tools</h1><WorkspaceToolsPanel input={{ stripeConnection: { state: "not_configured" } }} /></main></StrictMode>)
