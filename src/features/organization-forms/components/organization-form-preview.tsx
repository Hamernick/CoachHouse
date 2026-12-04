"use client"

import { useCallback, useId, useRef, useState } from "react"
import EyeIcon from "lucide-react/dist/esm/icons/eye"
import ArrowRightIcon from "lucide-react/dist/esm/icons/arrow-right"
import ArrowLeftIcon from "lucide-react/dist/esm/icons/arrow-left"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import { motion, useReducedMotion } from "motion/react"
import { ParticleButton as Button } from "@/components/ui/particle-ui"

import { WORKSPACE_SURFACE_MOTION } from "@/lib/workspace-canvas/surface-motion"
import {
  validateFormAnswers,
  normalizeFormAnswerInputs,
  type FormAnswer,
  type FormAnswerIssue,
  type FormSnapshot,
} from "../lib"
import { OrganizationFormAnswerField } from "./organization-form-answer-field"
import styles from "./organization-form-preview.module.css"

/** Local rehearsal, never submission. No nested form inside the Particle editor. */
export function OrganizationFormPreview({
  snapshot,
  compact = false,
  readOnly = false,
}: {
  readOnly?: boolean
  compact?: boolean
  snapshot: FormSnapshot
}) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const reducedMotion = useReducedMotion()
  const [answers, setAnswers] = useState<FormAnswer[]>([])
  const [issues, setIssues] = useState<FormAnswerIssue[]>([])
  const [checked, setChecked] = useState(false)
  const [page, setPage] = useState(0)
  const visibleQuestions = compact ? snapshot.questions.slice(page, page + 1) : snapshot.questions
  const hasNext = compact && page < snapshot.questions.length - 1
  function focusQuestion(index: number) {
    const question = snapshot.questions[index]
    if (!question) return
    setChecked(false)
    setPage(index)
    const selector = readOnly ? "[data-form-preview-page]" : `[id="${id}-${question.id}"]`
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(selector)?.focus({preventScroll: readOnly}))
  }
  const change = useCallback(
    (questionId: string, value: FormAnswer["value"]) => {
      setAnswers((current) => [
        ...current.filter((answer) => answer.questionId !== questionId),
        { questionId, value },
      ])
      setIssues((current) =>
        current.filter((issue) => issue.questionId !== questionId)
      )
      setChecked(false)
    },
    []
  )
  function nextQuestion() {
    if (readOnly) { focusQuestion(page + 1); return }
    const active = snapshot.questions[page]
    if (!active) return
    const normalized = normalizeFormAnswerInputs(snapshot, answers)
    const result = validateFormAnswers(snapshot, normalized)
    const issue = !result.ok && result.issues.find(issue => issue.questionId === active.id)
    if (issue) {
      setIssues([issue])
      focusQuestion(page)
      return
    }
    focusQuestion(page + 1)
  }
  const check = () => {
    const normalized = normalizeFormAnswerInputs(snapshot, answers)
    const result = validateFormAnswers(snapshot, normalized)
    setChecked(result.ok)
    setIssues(result.ok ? [] : result.issues)
    if (!result.ok) {
      const first = result.issues.find((issue) => issue.questionId)?.questionId
      if (first && compact) focusQuestion(snapshot.questions.findIndex(question => question.id === first))
      else if (first)
        root.current
          ?.querySelector<HTMLElement>(`[id="${id}-${first}"]`)
          ?.focus()
    }
  }
  const fields = visibleQuestions.map(question => (
    <OrganizationFormAnswerField
      key={question.id}
      id={`${id}-${question.id}`}
      question={question}
      value={answers.find(answer => answer.questionId === question.id)?.value}
      error={issues.find(issue => issue.questionId === question.id)?.message}
      onChange={change}
    />
  ))
  return (
    <motion.div
      ref={root}
      className={compact ? `nodrag nopan nowheel ${styles.compact}` : styles.preview}
      role="group"
      aria-label="Form preview"
      initial={reducedMotion ? false : { opacity: 0, y: 3 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        reducedMotion ? { duration: 0 } : WORKSPACE_SURFACE_MOTION.enterOpacity
      }
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return
        const target = event.target
        const textInput =
          target instanceof HTMLInputElement &&
          target.type !== "checkbox" &&
          target.type !== "radio"
        const textArea =
          target instanceof HTMLTextAreaElement &&
          (event.metaKey || event.ctrlKey)
        if (textInput || textArea) {
          event.preventDefault()
          event.stopPropagation()
          if (hasNext) nextQuestion()
          else check()
        }
      }}

    >
      {compact ? (
        <div className={styles.previewHeader}>
          <div className={styles.previewMeta}>
            <span className="inline-flex items-center gap-1.5"><EyeIcon aria-hidden className="size-3.5" />Preview</span>
            <span aria-live="polite" data-form-preview-page tabIndex={readOnly ? -1 : undefined} className="tabular-nums">Question {page + 1} of {snapshot.questions.length}</span>
          </div>
          <progress aria-hidden="true" className={styles.progress} value={page + 1} max={snapshot.questions.length} />
        </div>
      ) : <p className="text-muted-foreground text-xs">Try your questions. Preview answers aren’t saved.</p>}
      {readOnly ? <fieldset disabled className="min-w-0 border-0 p-0">{fields}</fieldset> : fields}
      <div className={compact ? styles.compactActions : styles.actions}>
        {compact && page > 0 && <Button type="button" size="md" color="secondary" variant="ghost"
          className={styles.check} onClick={() => focusQuestion(page - 1)}><ArrowLeftIcon aria-hidden className="size-3.5" />Back</Button>}
        {(hasNext || !readOnly) && <Button type="button" color={compact ? "primary" : "secondary"} variant={compact ? "solid" : "soft"} size="md"
          className={styles.check} onClick={hasNext ? nextQuestion : check}>
          {hasNext ? "Next question" : "Check answers"}
          {compact && (hasNext ? <ArrowRightIcon aria-hidden className="size-3.5" /> : <CheckIcon aria-hidden className="size-3.5" />)}
        </Button>}
      </div>
      {!readOnly && <p role="status" aria-live="polite" className="text-muted-foreground text-xs leading-relaxed">
        {checked ? "Answers look good. Nothing was submitted." : issues.length
          ? (issues.find(issue => !issue.questionId)?.message ?? "Check the highlighted questions.")
          : compact ? "Preview answers aren’t saved." : ""}
      </p>}
    </motion.div>
  )
}
