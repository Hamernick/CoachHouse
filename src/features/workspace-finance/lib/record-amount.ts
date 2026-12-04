/** The caller has already checked the unsigned decimal syntax and scale. */
export function parseUnsignedRecordCents(decimal: string) {
  const [whole, fraction = ""] = decimal.split(".")
  return Number(whole + fraction.padEnd(2, "0"))
}

const budgetDecimal = new Intl.NumberFormat("en-US", {
  useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2,
})

/** Format the original decimal so a stored string never passes through binary rounding. */
export function programBudgetCents(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return null
  const cents = parseUnsignedRecordCents(budgetDecimal.format(value as number | Intl.StringNumericLiteral))
  return Number.isSafeInteger(cents) ? cents : null
}

export function formatSignedRecordCents(cents: number) {
  if (!Number.isSafeInteger(cents)) throw new Error("Finance record exceeds exact integer precision.")
  const digits = String(Math.abs(cents)).padStart(3, "0")
  return (cents < 0 ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2)
}
