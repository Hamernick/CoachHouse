import { useState } from "react"
import { createRoot } from "react-dom/client"
import { useResearchDraftCheckpoint } from "@/features/workspace-ai/components/use-research-draft-checkpoint"
import { createResearchDraft } from "@/features/workspace-ai/lib/research-draft"
import type { ResearchResult } from "@/features/workspace-ai/research-types"

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const target = { organizationId: id(1), objectiveId: id(2), revision: 0 }
const results: Record<string, ResearchResult> = Object.fromEntries(["A", "B"].map((name, index) => [name, {
  runId: id(index + 3), target, title: name, summary: "", questions: [], sources: [], items: [
    { key: "first", title: "Note", description: `${name} body`, kind: "note", referenceId: null, evidenceIds: [], dependsOn: [] },
  ],
}]))
function Fixture() {
  const [selected, select] = useState<string | null>("A")
  const [restored, restore] = useState("")
  const result = selected ? results[selected] : null
  const recovery = useResearchDraftCheckpoint(result, target, draft => restore(draft.title))
  return <main>
    {["A", "B"].map(name => <button key={name} onClick={() => select(name)}>Open {name}</button>)}
    <button onClick={() => select(null)}>Withhold result</button>
    <button onClick={() => { if (result) void recovery.save({ ...createResearchDraft(result), title: "Edited body" }) }}>Save</button>
    <button onClick={recovery.retry}>Retry</button>
    <output data-testid="state">{JSON.stringify({ selected, restored, ready: recovery.ready, busy: recovery.busy,
      error: recovery.error, uncertain: recovery.uncertain, revision: recovery.checkpoint.revision, draft: recovery.checkpoint.draft })}</output>
  </main>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
