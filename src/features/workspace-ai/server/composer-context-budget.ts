import "server-only"
import type { ResearchSource } from "../research-types"
import { knowledgeDisclosedRecordSchema } from "../lib/knowledge-tool-contract"

type Prepared = { records: readonly unknown[]; tools: { sources: Map<string, ResearchSource> } }

/** Fit optional document text before its first model disclosure. Required context
 * and full-source dependencies stay intact; later explicit reads keep their cap. */
export function fitSelectedDocumentContext<T extends Prepared>(prepared: T, fits: (records: readonly unknown[]) => boolean): T {
  if (fits(prepared.records)) return prepared
  const documents = prepared.records.map(record => {
    const parsed = knowledgeDisclosedRecordSchema.safeParse(record)
    if (!parsed.success) return null
    const value = parsed.data
    return value.id.startsWith("document:") && value.contentAvailable && value.evidence.location?.kind === "reader_text"
      && value.evidence.textCoverage && !value.evidence.pdf ? value : null
  })
  const project = (limit: number) => prepared.records.map((original, index) => {
    const record = documents[index]
    if (!record || record.content.length <= limit) return original
    let end = limit
    if (/[\uD800-\uDBFF]/.test(record.content[end - 1])) end--
    const content = record.content.slice(0, end)
    const location = { ...record.evidence.location!, end: record.evidence.location!.start + content.length }
    return knowledgeDisclosedRecordSchema.parse({ ...record, content, truncated: true, status: "truncated", recovery: "narrow_source",
      evidence: { ...record.evidence, characters: content.length, coverage: "excerpt", location,
        textCoverage: { ...record.evidence.textCoverage!, complete: false, ranges: [{ start: location.start, end: location.end }] } } })
  })
  // Two UTF-16 units preserve at least one complete code point in every source.
  let lower = 2, upper = Math.max(0, ...documents.map(record => record?.content.length ?? 0)) - 1
  let best: readonly unknown[] | undefined
  while (lower <= upper) {
    const middle = Math.floor((lower + upper) / 2), records = project(middle)
    if (fits(records)) { best = records; lower = middle + 1 }
    else upper = middle - 1
  }
  // The unchanged admission gate refuses if mandatory context cannot fit.
  if (!best) return prepared
  const fitted = best
  const updates = documents.flatMap((record, index) => {
    if (!record) return []
    const projected = knowledgeDisclosedRecordSchema.parse(fitted[index])
    const source = prepared.tools.sources.get(record.id)
    if (!source || source.kind !== "workspace") throw new Error("Selected source evidence is unavailable.")
    return [[record.id, { ...source, evidence: projected.evidence }] as const]
  })
  // Update the existing map: execute/evidence closures and inherited source
  // unions must observe exactly the excerpt actually supplied to the model.
  for (const [id, source] of updates) prepared.tools.sources.set(id, source)
  return { ...prepared, records: fitted }
}
