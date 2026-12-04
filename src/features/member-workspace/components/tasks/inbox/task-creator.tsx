"use client"

import { useContext, useEffect, useRef, useState } from "react"
import { AlignLeft, Check, ChevronLeft, ChevronRight, CircleHelp, Plus, UserRoundPlus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { DocumentLibraryScope } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-document-library-read"
import { ParticleAssigneeAvatars, ParticleAssigneePicker, ParticleResponsibilityPeople } from "@/features/workspace-particles/client"
import type { InboxEntry, InboxItem, InboxTaskDetails } from "@/lib/workspace/task-inbox-store"
import { TaskCreatorDocuments, type DraftTaskDocument } from "./task-creator-documents"

const row = "h-10 w-full justify-start gap-3 rounded-none px-3 text-left text-sm font-normal"
const questionPrompt = "Ask a yes/no question"

export function TaskCreator({ existing, scope, busy, cancel, save }: {
  existing?: InboxItem
  scope: DocumentLibraryScope
  busy: boolean
  cancel: () => void
  save: (details: InboxTaskDetails, entries: InboxEntry[], documents: File[]) => void
}) {
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [showDescription, setShowDescription] = useState(false)
  const [assigneeIds, setAssigneeIds] = useState<string[]>([])
  const people = useContext(ParticleResponsibilityPeople)
  const [documents, setDocuments] = useState<DraftTaskDocument[]>([])
  const [questions, setQuestions] = useState<string[]>([])
  const [showQuestion, setShowQuestion] = useState(false)
  const [text, setText] = useState("")
  const initialFocus = useRef<HTMLInputElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => { (initialFocus.current ?? back.current)?.focus({ preventScroll: true }) }, [])
  const pendingQuestion = text.trim()
  const allQuestions = pendingQuestion ? [...questions, pendingQuestion] : questions
  const suggestedTitle = documents[0]?.file.name || allQuestions[0] || ""
  const taskName = title.trim() || suggestedTitle
  const canSave = !busy && (existing ? documents.length > 0 || allQuestions.length > 0 : Boolean(taskName))
  function addFiles(files: File[]) {
    if (!files.length) return
    const added = files.map(file => ({ id: crypto.randomUUID(), file }))
    setDocuments(previous => [...previous, ...added])
  }
  function finishQuestion() {
    if (pendingQuestion) setQuestions(previous => [...previous, pendingQuestion])
    setShowQuestion(false)
    setText("")
  }
  return <form aria-label={existing ? "Add task actions" : "Create task"} className="flex flex-col gap-3 p-3"
    onKeyDown={event => {
      if (event.key === "Escape" && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) {
        event.preventDefault()
        if (!busy) cancel()
      }
    }}
    onDragOver={event => { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "none" }}
    onDragEnter={event => event.stopPropagation()} onDragLeave={event => event.stopPropagation()}
    onDrop={event => { event.preventDefault(); event.stopPropagation() }}
    onSubmit={event => {
      event.preventDefault()
      if (!canSave) return
      save({ title: taskName, description: description.trim() || undefined,
        assigneeIds: assigneeIds.length ? assigneeIds : undefined },
        allQuestions.map(question => ({ kind: "question", title: question })),
        documents.map(({ file }) => file))
    }}>
    <div className="flex items-center justify-between gap-2">
      <Button ref={back} type="button" variant="ghost" size="icon" className="size-8 rounded-full bg-muted" aria-label="Back to tasks" disabled={busy} onClick={cancel}><ChevronLeft /></Button>
      <h3 className="min-w-0 truncate text-sm font-semibold">{existing ? existing.title : "Create task"}</h3>
      <Button type="submit" size="icon" className="size-8 rounded-full" aria-label="Save task" disabled={!canSave}><Check /></Button>
    </div>
    {!existing && <>
      <Input ref={initialFocus} aria-label="Task title" placeholder={suggestedTitle || "Task name"} maxLength={300} value={title} onChange={event => setTitle(event.target.value)}
        className="h-12 rounded-2xl border-0 bg-muted px-4 text-base font-medium shadow-none dark:bg-muted" />
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" className={row + " rounded-2xl bg-muted [@media(pointer:coarse)]:min-h-11"}
            disabled={busy}>
            <UserRoundPlus aria-hidden />
            <span className="flex-1">Assign people</span>
            {assigneeIds.length > 0 && <ParticleAssigneeAvatars ids={assigneeIds} people={people} />}
            <ChevronRight aria-hidden className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" aria-label="Assign people" className="w-64 max-w-[calc(100vw-24px)] space-y-2 rounded-2xl p-2 shadow-none">
          <ParticleAssigneePicker selected={assigneeIds} disabled={busy} includeInvited={false} onChange={setAssigneeIds} />
          <p className="px-1 text-xs text-muted-foreground">Assignments are saved on this device.</p>
        </PopoverContent>
      </Popover>
      {showDescription ? <Textarea autoFocus aria-label="Description" placeholder="Description" value={description} maxLength={4000} onChange={event => setDescription(event.target.value)} className="rounded-2xl bg-muted shadow-none" /> :
        <Button type="button" variant="ghost" className={row + " rounded-2xl bg-muted"} onClick={() => setShowDescription(true)}><AlignLeft />Add description</Button>}
    </>}
    <TaskCreatorDocuments scope={scope} documents={documents} disabled={busy} add={addFiles}
      remove={id => setDocuments(previous => previous.filter(document => document.id !== id))} />
    <section aria-label="Questions" className="divide-y divide-border/60 rounded-2xl bg-muted">
      {questions.map((question, index) => <div key={index} className="flex min-h-10 items-center gap-3 px-3 text-sm">
        <CircleHelp aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{question}</span>
        <Button type="button" variant="ghost" size="icon" aria-label={"Remove " + question} className="size-8" disabled={busy}
          onClick={() => setQuestions(previous => previous.filter((_, i) => i !== index))}><X aria-hidden /></Button>
      </div>)}
      {showQuestion ? <div className="flex flex-wrap items-center gap-1 px-2 py-1">
        <Input autoFocus aria-label={questionPrompt} placeholder={questionPrompt} value={text} maxLength={300} onChange={event => setText(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); finishQuestion() } }} className="h-8 min-w-0 flex-1 border-0 bg-transparent shadow-none" />
        <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Add question" disabled={busy || !pendingQuestion} onClick={finishQuestion}><Plus aria-hidden /></Button>
      </div> : <Button type="button" variant="ghost" className={row + " rounded-2xl [@media(pointer:coarse)]:min-h-11"} disabled={busy}
        onClick={() => setShowQuestion(true)}><CircleHelp aria-hidden />Question<ChevronRight aria-hidden className="ml-auto opacity-50" /></Button>}
    </section>
  </form>
}
