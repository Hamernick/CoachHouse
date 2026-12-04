import type { ResearchResult } from "../research-types"

/** Local identities for form preview controls. No original source or command IDs leave the projection. */
function previewId(index: number) {
  return `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`
}

export function originalChatPlanItems(result: ResearchResult) {
  return result.items.map(item => {
    const budgetRows = result.outputBindings?.find(binding => binding.itemKey === item.key)?.budgetRows
    return {
      key: item.key, kind: item.kind, title: item.title, description: item.description,
      ...(budgetRows && {budgetRows}),
      ...(item.form && { questions: item.form.questions.map((question, index) => ({
        ...question, id: previewId(index),
        ...("rows" in question && {
          rows: question.rows.map((row, i) => ({label: row.label, id: previewId(i)})),
          columns: question.columns.map((column, i) => ({label: column.label, id: previewId(i)})),
        }),
      })) }),
    }
  })
}
