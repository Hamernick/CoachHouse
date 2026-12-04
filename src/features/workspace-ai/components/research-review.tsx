import { OrganizationFormBuilder } from "@/features/organization-forms/client"
import { ResearchOutputCoverage } from "./research-output-coverage"
import type { ResearchResult } from "../research-types"
import { ResearchSources } from "./research-sources"
import { researchPresentationEnabled } from "../lib/research-presentation"
import { ResearchPlanPresentation } from "./research-presentation"

export type ResearchPlanContext = { title: string; members: { id: string; title: string }[] }

export function ResearchReview({ result, plan, shownSummary, compact = false }: { result: ResearchResult; plan?: ResearchPlanContext; shownSummary?: string | null; compact?: boolean }) {
  if (!researchPresentationEnabled && (result.formEdits?.length || result.items.some(item => item.kind === "form" || item.kind === "data_view")))
    return <p role="alert" className="text-sm text-muted-foreground">Working-output composition is unavailable. Your saved draft is retained.</p>
  const removed = result.removeReferences ?? []
  const noteEdits = result.noteEdits ?? []
  const title = (reference: string) => plan?.members.find(member => `particle:${member.id}` === reference)?.title
    ?? result.sources.find(source => source.id === reference)?.title
    ?? result.items.find(item => item.kind === "reference" && item.referenceId === reference)?.title ?? "Existing item"
  const itemTitle = (key: string) => {
    const item = result.items.find(item => item.key === key)
    return item?.kind === "reference" && item.referenceId ? title(item.referenceId) : item?.title ?? key
  }
  return <div className="space-y-2">
    {(!compact || result.unfulfilled?.length || result.items.some(item => item.kind === "form" || item.kind === "data_view")) && <ResearchOutputCoverage result={result} />}
    {result.summary !== shownSummary && <p className="text-sm">{result.summary}</p>}
    {plan && <p className="text-xs text-muted-foreground">{result.formEdits?.length ? "The reviewed form questions and any note changes below apply on acceptance. Published versions and responses stay unchanged." : noteEdits.length ? "Only the note bodies shown below change; other content and completion stay unchanged." : "Existing content and completion stay unchanged."} Items not mentioned stay in {plan.title}.</p>}
    {result.questions.length > 0 && <ul className="list-disc space-y-1 pl-4 text-sm">{result.questions.map(question => <li key={question}>{question}</li>)}</ul>}
    {researchPresentationEnabled ? <ResearchPlanPresentation result={result} plan={plan} canvasCards={compact} /> : <ul aria-label="Proposed plan items" className="space-y-2 text-sm">{result.items.map(item => <li key={item.key}>
      <span className="font-medium">{item.kind === "reference" && item.referenceId ? title(item.referenceId) : item.title}</span>
      {plan && <span className="ml-2 text-xs text-muted-foreground">{item.kind === "reference" && plan.members.some(member => `particle:${member.id}` === item.referenceId) ? "Existing" : "Add to plan"}</span>}
      {item.kind !== "reference" && <p className="text-xs text-muted-foreground">{item.description}</p>}
      {(plan || item.dependsOn.length > 0) && <p className="text-xs text-muted-foreground">{item.dependsOn.length ? `After: ${item.dependsOn.map(key => itemTitle(key)).join(", ")}` : "No unconditional prerequisites"}</p>}
      {result.decisions?.find(decision => decision.itemKey === item.key)?.outcomes.map(outcome => <p key={outcome.key} className="text-xs text-muted-foreground"><span className="font-medium">{outcome.label}</span>: {outcome.next.length ? outcome.next.map(key => itemTitle(key)).join(", ") : "No further action proposed"}</p>)}
    </li>)}</ul>}
    {result.formEdits?.map(edit => <section key={edit.referenceId} aria-label="Proposed form changes" className="space-y-2 border-t border-border pt-3">
      <p className="font-medium">{title(edit.referenceId)}</p>
      <ul aria-label="Removed questions">{edit.before.questions.filter(question => !edit.definition.questions.some(value => value.id === question.id)).map(question => <li key={question.id}>Remove: {question.label || "Untitled question"}</li>)}</ul>
      <details><summary>Current questions</summary><OrganizationFormBuilder definition={edit.before} disabled onChange={() => undefined} /></details>
      <details open><summary>Proposed questions</summary><OrganizationFormBuilder definition={edit.definition} disabled onChange={() => undefined} /></details>
    </section>)}
    {noteEdits.length > 0 && <section aria-label="Proposed note replacements" className="space-y-3 border-t border-border pt-3">
      <p className="text-xs text-muted-foreground">Accepting this plan proposal replaces each note’s full plain-text body everywhere the note is used.</p>
      {noteEdits.map(note => <div key={note.referenceId} className="min-w-0 space-y-1">
        <p className="break-words text-sm font-medium">Replacement body for {title(note.referenceId)}</p>
        <p className="whitespace-pre-wrap break-words text-sm">{note.content || <span className="text-muted-foreground">Empty note</span>}</p>
      </div>)}
    </section>}
    {removed.length > 0 && <div className="space-y-1 text-xs text-muted-foreground"><p>Remove from plan; keep in workspace:</p><ul aria-label="Research membership removals">{removed.map(reference => <li key={reference}>{title(reference)}</li>)}</ul></div>}
    {(!compact || result.sources.length > 0) && <ResearchSources sources={result.sources} />}
  </div>
}
