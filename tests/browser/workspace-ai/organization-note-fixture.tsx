import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import { Toaster } from "sonner"
import { NuqsAdapter } from "nuqs/adapters/react"
import { DocumentsTab } from "@/components/organization/org-profile-card/tabs/documents-tab"
import { Button } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import "@/app/globals.css"

function Fixture() {
  const [visible, setVisible] = useState(true)
  const [otherActor, setOtherActor] = useState(false)
  return <NuqsAdapter><TooltipProvider><main className="mx-auto max-w-5xl p-4">
    <p>Fictional native note fixture. Simulated authenticated actions; no database or provider connection.</p>
    <div className="flex flex-wrap gap-2 py-4">
      <Button onClick={() => setVisible(value => !value)}>{visible ? "Leave Documents" : "Return to Documents"}</Button>
      <Button onClick={() => setOtherActor(value => !value)}>Switch fixture actor</Button>
    </div>
    {visible && <DocumentsTab organizationId="00000000-0000-4000-8000-000000000001"
      userId={otherActor ? "00000000-0000-4000-8000-000000000009" : "00000000-0000-4000-8000-000000000003"}
      documents={{}} policyEntries={[]} policyProgramOptions={[]} policyPeopleOptions={[]}
      roadmapSections={[]} editMode canEdit />}
    <Toaster />
  </main></TooltipProvider></NuqsAdapter>
}
createRoot(document.getElementById("root")!).render(<StrictMode><Fixture /></StrictMode>)
