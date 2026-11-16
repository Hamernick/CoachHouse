"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Questionnaire, QuestionnaireActions, QuestionnaireChoice, QuestionnaireChoices,
  QuestionnaireDescription, QuestionnaireError, QuestionnaireInput, QuestionnaireItem,
  QuestionnaireNext, QuestionnairePrevious, QuestionnaireProgress, QuestionnaireSkip, QuestionnaireTitle,
} from "@/components/ui/questionnaire"
import { cancelManagedWorkspaceQuestion, readManagedWorkspaceQuestion, saveManagedWorkspaceQuestionDraft } from "../research-actions"
import { validateManagedQuestionDraft, type ManagedQuestionResponseRequest, type NewObjectiveTarget } from "../research-types"
import type { ManagedQuestionDraft, ManagedQuestionProjection } from "../managed-conversation-types"

type Props = {
  userId: string
  runId: string
  target: NewObjectiveTarget
  question: ManagedQuestionProjection
  onResponse: (request: ManagedQuestionResponseRequest) => Promise<void>
  onRefreshRun: () => Promise<void>
  onBusyChange: (busy: boolean) => void
}

export function ManagedChatQuestionnaire(props: Props) {
  return <QuestionnaireSession key={JSON.stringify([props.userId, props.target.organizationId, props.target.canvasId, props.runId, props.question.id, props.question.revision])} {...props} />
}

function QuestionnaireSession({ runId, target, question: incoming, onResponse, onRefreshRun, onBusyChange }: Props) {
  const [question, setQuestion] = useState(incoming)
  const [draft, setDraft] = useState<ManagedQuestionDraft>(incoming.draft)
  const [saving, setSaving] = useState(false), [sending, setSending] = useState(false), [stopping, setStopping] = useState(false)
  const [checking, setChecking] = useState(false)
  const [uncertain, setUncertain] = useState(false), [conflict, setConflict] = useState(false), [denied, setDenied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const current = useRef({ question, draft, onRefreshRun })
  current.current = { question, draft, onRefreshRun }
  const alive = useRef(false), epoch = useRef(0), writing = useRef(false)
  const draftOperation = useRef<{ operationId: string; draft: ManagedQuestionDraft } | null>(null)
  const responseOperation = useRef<ManagedQuestionResponseRequest | null>(null)
  const cancelOperation = useRef<string | null>(null)
  const saved = JSON.stringify(question.draft), dirty = JSON.stringify(draft) !== saved
  const locked = denied || uncertain || conflict || checking || sending || stopping || question.state !== "pending" || Boolean(question.receipt) || Boolean(responseOperation.current)
  const busy = stopping || (!denied && (dirty || saving || sending || uncertain || conflict))

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { onBusyChange(busy); return () => onBusyChange(false) }, [busy, onBusyChange])
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [busy])
  useEffect(() => {
    if (incoming === current.current.question) return
    if (JSON.stringify(incoming) === JSON.stringify(current.current.question)) return
    const localDirty = JSON.stringify(current.current.draft) !== JSON.stringify(current.current.question.draft)
    const ownSave = draftOperation.current?.operationId === incoming.lastDraftOperationId
    if (incoming.state !== "pending") {
      epoch.current++; writing.current = false; setSaving(false); setChecking(false)
      setQuestion(incoming); setDraft(incoming.draft)
      return
    }
    if (incoming.draftRevision !== current.current.question.draftRevision && localDirty && !ownSave) setConflict(true)
    else if (!localDirty) setDraft(incoming.draft)
    setQuestion(incoming)
  }, [incoming])
  const revalidate = useEffectEvent(() => { if (!writing.current) void refresh() })
  useEffect(() => {
    const check = () => { if (document.visibilityState === "visible") revalidate() }
    window.addEventListener("focus", check)
    document.addEventListener("visibilitychange", check)
    return () => { window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check) }
  }, [])

  const persistDraft = useEffectEvent(() => { void saveDraft() })
  useEffect(() => {
    if (!dirty || locked || writing.current) return
    const timer = setTimeout(persistDraft, 300)
    return () => clearTimeout(timer)
  }, [draft, saved, dirty, locked, saving, checking])

  async function saveDraft() {
    if (writing.current || draftOperation.current || locked) return
    writing.current = true; setSaving(true); setError(null)
    const version = epoch.current, base = current.current.question
    const attempt = { operationId: crypto.randomUUID(), draft: current.current.draft }
    draftOperation.current = attempt
    try {
      const result = await saveManagedWorkspaceQuestionDraft({ id: runId, target, questionId: base.id, revision: base.revision,
        draftRevision: base.draftRevision, operationId: attempt.operationId, draft: [...attempt.draft].map(answer => ({ ...answer, values: [...answer.values] })) })
      if (!alive.current || version !== epoch.current) return
      if (result.runId !== runId) { setUncertain(true); setError("Answers could not be confirmed. Check status."); return }
      if (result.state === "denied") { conceal(); return }
      if (result.state === "unknown") { setUncertain(true); setError("Answers could not be confirmed. Check status."); return }
      if (result.question.id !== base.id || result.question.revision !== base.revision) { conceal(); return }
      if (result.state === "conflict") {
        setQuestion(result.question); setConflict(true); setError("Saved answers changed. Reload answers before continuing.")
      } else if (result.question.lastDraftOperationId === attempt.operationId) {
        setQuestion(result.question); draftOperation.current = null
      } else { setUncertain(true); setError("Answers could not be confirmed. Check status.") }
    } catch { if (alive.current && version === epoch.current) { setUncertain(true); setError("Answers could not be confirmed. Check status.") } }
    finally { if (alive.current && version === epoch.current) { writing.current = false; setSaving(false) } }
  }

  function conceal() {
    epoch.current++; writing.current = false; draftOperation.current = null
    current.current.draft = []; setDraft([]); setSaving(false); setChecking(false); setDenied(true)
    setError("This question is no longer available. You can still request Stop.")
  }

  async function refresh(replaceDraft = false) {
    if (writing.current) return
    writing.current = true
    const version = ++epoch.current
    setChecking(true); setError(null)
    try {
      const result = await readManagedWorkspaceQuestion({ id: runId, target })
      if (!alive.current || version !== epoch.current) return
      if (result.runId !== runId || result.state === "unknown") { setUncertain(true); setError("Question status could not be confirmed. Try checking again."); return }
      if (result.state === "denied") { conceal(); return }
      const next = result.question
      if (!next || next.id !== incoming.id || next.revision !== incoming.revision) { await current.current.onRefreshRun(); return }
      const attempt = draftOperation.current
      if (attempt && next.lastDraftOperationId !== attempt.operationId && !replaceDraft) {
        setUncertain(true); setError("Saving is still unconfirmed. Keep these answers and check status again."); return
      }
      if (!replaceDraft && dirty && next.draftRevision !== current.current.question.draftRevision && !attempt) {
        setQuestion(next); setConflict(true); setError("Saved answers changed. Reload answers before continuing."); return
      }
      if (replaceDraft || !dirty) setDraft(next.draft)
      setQuestion(next); draftOperation.current = null; writing.current = false
      setUncertain(false); setConflict(false)
      if (next.state !== "pending") await current.current.onRefreshRun()
    } catch { if (alive.current && version === epoch.current) { setUncertain(true); setError("Question status could not be confirmed. Try checking again.") } }
    finally { if (alive.current && version === epoch.current) { writing.current = false; setChecking(false) } }
  }

  function edit(name: string, change: (answer: ManagedQuestionDraft[number]) => ManagedQuestionDraft[number]) {
    if (locked) return
    const existing = current.current.draft.find(answer => answer.name === name) ?? { name, values: [], text: null, skipped: false }
    const next = [...current.current.draft.filter(answer => answer.name !== name), change(existing)]
    try {
      const canonical = validateManagedQuestionDraft(question.questionnaire, next)
      current.current.draft = canonical; setDraft(canonical); setError(null)
    } catch { setError("Answers must match the choices and use no more than 2000 text characters in total.") }
  }

  async function submit() {
    if (locked || writing.current || dirty || !question.canSubmit || responseOperation.current) return
    try { validateManagedQuestionDraft(question.questionnaire, draft, true) }
    catch { setError("Answer every question or explicitly skip optional questions."); return }
    const request: ManagedQuestionResponseRequest = { kind: "managed_question_response", id: runId, target, questionId: question.id,
      revision: question.revision, draftRevision: question.draftRevision, operationId: crypto.randomUUID(), mode: "answer" }
    responseOperation.current = request; setSending(true); setError(null)
    const version = epoch.current
    try { await onResponse(request) }
    catch { if (alive.current && version === epoch.current) setError("The answer could not be confirmed. Check status before continuing.") }
    finally { if (alive.current) { setSending(false); setUncertain(true) } }
  }

  async function cancel() {
    if (stopping) return
    const operationId = cancelOperation.current ?? crypto.randomUUID()
    cancelOperation.current = operationId; setStopping(true)
    const version = epoch.current
    try {
      const result = await cancelManagedWorkspaceQuestion({ id: runId, target, questionId: incoming.id, revision: incoming.revision,
        draftRevision: current.current.question.draftRevision, operationId })
      if (!alive.current || version !== epoch.current) return
      if ("error" in result) setError(result.error)
      else { setError("Stop requested. Check status to confirm."); await current.current.onRefreshRun() }
    } catch { if (alive.current && version === epoch.current) setError("Stop could not be confirmed. Try Stop again or check status.") }
    finally { if (alive.current) setStopping(false) }
  }

  return <section aria-label="Question from assistant" className="flex min-w-0 flex-col gap-3">
    {!denied && <>
      <h3 className="text-sm font-medium">{question.questionnaire.title}</h3>
      <Questionnaire items={question.questionnaire.items} aria-busy={saving || sending} onSubmit={event => { event.preventDefault(); void submit() }}>
        <QuestionnaireProgress />
        {question.questionnaire.items.map(item => {
          const answer = draft.find(entry => entry.name === item.name)
          return <QuestionnaireItem key={item.name} name={item.name} required={item.required} multiple={item.multiple}
            onStatusChange={status => { if (status === "skipped" && !answer?.skipped) edit(item.name, value => ({ ...value, values: [], text: null, skipped: true })) }}>
            <QuestionnaireTitle>{item.prompt}</QuestionnaireTitle>
            {item.description && <QuestionnaireDescription>{item.description}</QuestionnaireDescription>}
            <QuestionnaireChoices>
              {item.choices.map(choice => <QuestionnaireChoice key={choice.value} value={choice.value} disabled={locked}
                checked={answer?.values.includes(choice.value) ?? false} onChange={event => edit(item.name, value => ({
                  ...value, skipped: false, text: item.multiple ? value.text : null,
                  values: item.multiple ? event.target.checked ? [...value.values, choice.value] : value.values.filter(id => id !== choice.value) : event.target.checked ? [choice.value] : [],
                }))}>
                <span className="flex flex-col gap-1"><span>{choice.label}</span>{choice.description && <span className="text-muted-foreground text-xs">{choice.description}</span>}</span>
              </QuestionnaireChoice>)}
              {item.input && <QuestionnaireInput aria-label={item.input.label} placeholder={item.input.placeholder} disabled={locked}
                maxLength={2000} value={answer?.text ?? ""} onChange={event => edit(item.name, value => ({
                  ...value, skipped: false, values: item.multiple ? value.values : [], text: event.target.value || null,
                }))} />}
            </QuestionnaireChoices>
            {answer?.skipped && <p className="text-muted-foreground text-sm">Skipped.</p>}
            <QuestionnaireError />
          </QuestionnaireItem>
        })}
        <QuestionnaireActions>
          <QuestionnairePrevious disabled={locked} />
          <QuestionnaireSkip disabled={locked} />
          <QuestionnaireNext disabled={locked} />
          <Button type="button" className="min-h-11" disabled={locked || saving || dirty || !question.canSubmit} onClick={() => void submit()}>Submit answers</Button>
        </QuestionnaireActions>
      </Questionnaire>
      <p role="status" className="text-muted-foreground text-xs">{question.state === "canceled" ? "Question canceled." : question.cancellation ? "Stop requested. Check run status." : ["answered", "skipped"].includes(question.state) ? "Answer submitted. Waiting for reply." : sending ? "Submitting answers…" : checking ? "Checking question…" : saving || dirty ? "Saving answers…" : uncertain || question.state === "unknown" ? "Answer status is unconfirmed." : "Answers saved."}</p>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={saving || checking} onClick={() => void refresh(conflict)}>{conflict ? "Reload saved answers" : "Check question status"}</Button>
      <Button type="button" variant="ghost" className="min-h-11" disabled={stopping} onClick={() => void cancel()}>{stopping ? "Requesting Stop…" : "Cancel question and stop"}</Button>
    </div>
  </section>
}
