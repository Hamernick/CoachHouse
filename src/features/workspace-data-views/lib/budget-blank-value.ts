// Infer ordinary decimals only when JavaScript's native number round-trip keeps
// their value. Codes, padded numbers and high-precision identifiers stay text.
export function inferBudgetBlankType(value: string): "number" | "text" {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return "text"
  const number = Number(value)
  const canonical = value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value
  return Number.isFinite(number) && String(number) === canonical ? "number" : "text"
}
