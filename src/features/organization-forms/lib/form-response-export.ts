import { z } from "zod"
import { formResponsePageSchema, formResponseSchema } from "./form-intake"
import { validateFormAnswers } from "./form-answers"
import { displayChoiceAnswer } from "./form-other-answer"
import { displayGridAnswer } from "./form-grid-answers"
import type { FormAnswer } from "./form-answers"
import type { FormSnapshotQuestion } from "./form-version"

/** Both export scopes are bounded and fail as a whole; no truncated downloads. */
export const FORM_RESPONSE_EXPORT_ROW_LIMIT = 10_000
export const formResponseExportSnapshotSchema = formResponsePageSchema.extend({
  responses: z.array(formResponseSchema).max(FORM_RESPONSE_EXPORT_ROW_LIMIT), next: z.null(),
  count: z.int().nonnegative().max(FORM_RESPONSE_EXPORT_ROW_LIMIT),
}).refine(value => value.count === value.responses.length, "Incomplete export snapshot")
export const FORM_RESPONSE_EXPORT_LIMIT = 16 * 1024 * 1024
export class FormResponseExportSizeError extends Error {}

function cell(value: string | number): string {
  // Quote every cell and neutralize spreadsheet formulas in untrusted text,
  // including headers and whitespace/control-prefixed values. Numbers stay numeric.
  const text = String(value)
  const safe = typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/u.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}
function answer(question: FormSnapshotQuestion, value: FormAnswer["value"] | undefined): string | number {
  if (value === undefined) return ""
  if ("rows" in question) return displayGridAnswer(question, value)
  if ("options" in question) return displayChoiceAnswer(question, value)
  return typeof value === "number" ? value : String(value)
}

export function exportFormResponsePage(input: unknown, versionId: string): string {
  return serializeResponses(formResponsePageSchema.parse(input), versionId)
}

export function exportAllFormResponses(input: unknown, versionId: string): string {
  return serializeResponses(formResponseExportSnapshotSchema.parse(input), versionId)
}

function serializeResponses(page: { version: import("./form-version").FormVersion; responses: import("./form-intake").FormResponse[] }, versionId: string): string {
  const encoder = new TextEncoder(); const chunks = ["\ufeff"]; let bytes = 3
  for (const row of responseRows(page, versionId)) {
    const line = `${row.map(cell).join(",")}\r\n`
    bytes += encoder.encode(line).byteLength
    if (bytes > FORM_RESPONSE_EXPORT_LIMIT) throw new FormResponseExportSizeError("Export too large")
    chunks.push(line)
  }
  return chunks.join("")
}

export function* responseRows(page: { version: import("./form-version").FormVersion; responses: import("./form-intake").FormResponse[] }, versionId: string): Generator<(string | number)[]> {
  if (page.version.id !== versionId || new Set(page.responses.map(row => row.id)).size !== page.responses.length)
    throw new Error("Invalid export identity")
  const questions = page.version.definition.questions
  yield ["Response ID", "Version ID", "Revision", "Submitted at (UTC)", "Updated at (UTC)",
    ...questions.map(question => `${question.label} [${question.id}]`)]
  for (const response of page.responses) {
    if (response.versionId !== versionId || !validateFormAnswers(page.version.definition, response.answers).ok)
      throw new Error("Invalid export response")
    yield [response.id, versionId, response.revision, new Date(response.submittedAt).toISOString(), new Date(response.updatedAt).toISOString(),
      ...questions.map(question => answer(question, response.answers.find(value => value.questionId === question.id)?.value))]
  }
}
