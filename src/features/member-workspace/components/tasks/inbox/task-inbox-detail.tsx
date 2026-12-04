"use client"

import { useContext, useEffect, useState } from "react"
import { ArrowUpRight, Check, ChevronDown, FileText, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ParticleResponsibilityPeople } from "@/features/workspace-particles/client"
import { Questionnaire, QuestionnaireChoices, QuestionnaireChoice, QuestionnaireItem, QuestionnaireSubmit, QuestionnaireTitle } from "@/components/ui/questionnaire"
import { TaskStatusMark } from "./task-status-mark"
import { TaskDocumentLabel } from "./task-document-label"
import { readInboxFile, type InboxAction, type InboxItem } from "@/lib/workspace/task-inbox-store"

function TaskFilePreview({ scope, fileId, ready }: { scope: string; fileId: string; ready?: (ready: boolean) => void }) {
  const [file, setFile] = useState<File>()
  const [url, setUrl] = useState("")
  const [text, setText] = useState<string>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    let objectUrl = ""
    async function load() {
      const blob = await readInboxFile(scope, fileId)
      if (!blob) throw new Error("Missing file")
      if (!alive) return
      objectUrl = URL.createObjectURL(blob)
      setFile(blob)
      setUrl(objectUrl)
      if (/\.(txt|md|csv)$/i.test(blob.name) || blob.type.startsWith("text/")) {
        const preview = await blob.slice(0, 32000).text()
        if (alive) { setText(preview); ready?.(true) }
      }
    }
    void load().catch(() => { if (alive) setFailed(true) })
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [scope, fileId, ready])
  if (failed) return <p role="alert">This file could not be opened.</p>
  if (!file) return <p role="status" className="text-sm text-muted-foreground">Opening file…</p>
  return <div className="space-y-2">
    {text !== undefined && <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-4 font-sans text-sm">{text}</pre>}
    {/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) && <img src={url} onLoad={() => ready?.(true)} alt={file.name} className="mx-auto max-h-48 max-w-full rounded-lg object-contain" />}
    {file.type === "application/pdf" && <Button asChild size="sm" variant="outline" className="mr-2 rounded-full">
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => ready?.(true)}>Open PDF<ArrowUpRight /></a></Button>}
    <Button asChild size="sm" variant="outline" className="rounded-full"><a href={url} onClick={() => ready?.(true)} download={file.name}><FileText />Download file</a></Button>
  </div>
}

function ActionResponse({ scope, item, busy, respond }: {
  scope: string; item: InboxAction; busy: boolean; respond: (answer: string | null) => void
}) {
  const [fileReady, setFileReady] = useState(false)
  const choices = item.kind === "meeting" ? ["Accept", "Decline"] : ["Yes", "No"]
  const prompt = item.kind === "meeting" ? "Will you attend?" : item.title
  const options = [{ name: "response", prompt, required: true, choices: choices.map(label => ({ value: label, label })) }]
  const isQuestion = item.kind === "meeting" || item.kind === "question"
  return <div className="space-y-3 pb-3 pl-9">
      {item.fileId && <TaskFilePreview scope={scope} fileId={item.fileId} ready={setFileReady} />}
      {item.completedAt ? <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{item.answer} · {new Date(item.completedAt).toLocaleDateString()}</span>
        <Button variant="outline" size="sm" onClick={() => respond(null)} disabled={busy}>Reopen</Button>
      </div> : isQuestion ? <Questionnaire items={options} onSubmit={event => {
        event.preventDefault()
        const answer = new FormData(event.currentTarget).get("response")
        if (typeof answer === "string" && choices.includes(answer)) respond(answer)
      }}>
        <QuestionnaireItem name="response" required>
          <QuestionnaireTitle className={item.kind === "question" ? "sr-only" : ""}>{prompt}</QuestionnaireTitle>
          <QuestionnaireChoices className="flex-row">{choices.map(choice => <QuestionnaireChoice key={choice} value={choice}>{choice}</QuestionnaireChoice>)}</QuestionnaireChoices>
        </QuestionnaireItem>
        <QuestionnaireSubmit disabled={busy}>Save response</QuestionnaireSubmit>
      </Questionnaire> : <Button disabled={busy || (item.kind === "review" && !fileReady)} size="sm" className="rounded-full" onClick={() => respond(item.kind === "review" ? "Reviewed" : "Completed")}><Check />{item.kind === "review" ? "Mark reviewed" : "Mark done"}</Button>}
  </div>
}

const pendingLabels = { review: "Review document", meeting: "Respond to invitation", question: "Answer question", task: "Mark complete" }

export function TaskInboxDetail({ scope, item, busy, respond, start, addActions }: {
  scope: string; item: InboxItem; busy: boolean
  addActions: () => void
  start: (id: string) => void; respond: (id: string | null, answer: string | null) => void
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [openDocument, setOpenDocument] = useState<string | null>(null)
  const people = useContext(ParticleResponsibilityPeople)
  const complete = item.actions.filter(action => action.completedAt !== null).length
  return <div className="w-full p-5">
    <h3 className="break-words text-lg font-semibold tracking-tight">{item.title}</h3>
    {item.description && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.description}</p>}
    {item.assigneeIds?.length ? <div role="group" aria-label="Assignees" className="mt-2 flex items-baseline gap-2 text-xs text-muted-foreground">
      <span className="shrink-0">Assigned to</span>
      <span className="min-w-0 break-words text-foreground">{people
        ? item.assigneeIds.map(id => people.find(person => person.id === id)?.name ?? "Unavailable teammate").join(", ")
        : `${item.assigneeIds.length} ${item.assigneeIds.length === 1 ? "teammate" : "teammates"}`}</span>
    </div> : null}
    {(item.startsAt != null || item.dueAt != null) && <dl className="mt-2 space-y-1 text-xs text-muted-foreground">
      {([["Start", item.startsAt], ["Due", item.dueAt]] as const).map(([label, value]) => value != null && <div key={label} className="flex justify-between gap-2"><dt>{label}</dt>
        <dd><time dateTime={new Date(value).toISOString()}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(value)}</time></dd></div>)}
    </dl>}
    {item.documents?.length ? <section aria-label="Documents" className="mt-4">
      <h4 className="text-sm font-medium">Documents</h4>
      <ul className="mt-1 divide-y divide-border/60 rounded-xl border">
        {item.documents.map(file => <li key={file.id}>
          <Button type="button" variant="ghost" aria-expanded={openDocument === file.id}
            className="h-auto min-h-12 w-full justify-start gap-2 px-3 py-1"
            onClick={() => setOpenDocument(openDocument === file.id ? null : file.id)}>
            <TaskDocumentLabel file={file} />
            <ChevronDown aria-hidden className="text-muted-foreground in-aria-expanded:rotate-180" />
          </Button>
          {openDocument === file.id && <div className="px-3 pb-3"><TaskFilePreview scope={scope} fileId={file.id} /></div>}
        </li>)}
      </ul>
    </section> : null}
    {item.actions.length > 0 && <p className="mt-0.5 text-sm text-muted-foreground">{complete} of {item.actions.length} complete</p>}
    {item.actions.length ? <ul className="mt-4 space-y-1">{item.actions.map(action => <li key={action.id}>
      <Button variant="ghost" aria-expanded={expanded === action.id} className="h-auto min-h-12 w-full items-start justify-start gap-3 whitespace-normal px-1.5 py-2 text-left"
        onClick={() => {
          const next = expanded === action.id ? null : action.id
          setExpanded(next)
          if (next && !action.startedAt && !action.completedAt) start(next)
        }}>
        <TaskStatusMark item={action} />
        <span className="min-w-0"><span className="block break-words text-sm font-medium">{action.title}</span>
          <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{action.answer ?? pendingLabels[action.kind]}</span></span>
      </Button>
      {expanded === action.id && <ActionResponse scope={scope} item={action} busy={busy} respond={answer => {
        respond(action.id, answer)
        setExpanded(null)
      }} />}
    </li>)}</ul> : <Button variant="outline" size="sm" className="mt-4 rounded-full" disabled={busy}
      onClick={() => respond(null, item.completedAt ? null : "Completed")}>
      <TaskStatusMark item={item} />{item.completedAt ? "Reopen" : "Mark done"}</Button>}
    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={addActions} className="mt-2 rounded-full text-muted-foreground"><Plus />Add actions</Button>
  </div>
}
