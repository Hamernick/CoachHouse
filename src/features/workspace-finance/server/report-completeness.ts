/** Export bounds match the existing readers; drawer reads remain best-effort. */
export class FinanceReportLimitError extends Error {
  constructor() {
    super("Finance report exceeds the supported limit of 500 rows per source. No file was generated.")
    this.name = "FinanceReportLimitError"
  }
}

export function assertCompleteFinanceReportRead({
  data,
  count,
}: {
  data: readonly unknown[] | null
  count: number | null | undefined
}) {
  // Count and rows must come from the same authorized, filtered query response.
  if (count == null || !Number.isSafeInteger(count) || count < 0 || !data) {
    throw new Error("Finance report completeness could not be verified.")
  }
  if (count > 500) throw new FinanceReportLimitError()
  if (data.length !== count) {
    throw new Error("Finance report source returned incomplete rows.")
  }
}
