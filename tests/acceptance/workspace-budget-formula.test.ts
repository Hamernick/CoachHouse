import { describe, expect, it } from "vitest"
import { budgetColumnAddress, calculateBudgetFormula } from "@/features/workspace-data-views/lib/budget-formula"

const columns = [{ key: "category" }, { key: "amount" }, { key: "units" }]
const rows = [
  { category: "Transit", amount: "12.50", units: "3" },
  { category: "Meals", amount: "18.25", units: "4" },
  { category: "", amount: "", units: "0" },
]
const calc = (formula: string) => calculateBudgetFormula(formula, columns, rows)

describe("budget sheet formula entry", () => {
  it.each([
    ["=SUM(B1:B2)", "30.75"],
    ["=SUM(A1:C3,1)", "38.75"],
    ["=AVERAGE(B1:B3)", "15.38"],
    ["=MIN(B2:B1)", "12.5"],
    ["=MAX(B1:B2,21)", "21"],
    ["=COUNT(A1:C3)", "5"],
    ["=COUNT(A1,B1,B3)", "1"],
    ["=B1 * C1 + B2 * C2", "110.5"],
    ["= (B1 + B2) / 3", "10.25"],
    ["=0.1 + 0.2", "0.3"],
    ["=1.005", "1.01"],
    ["=-1.005", "-1.01"],
    ["=(1/3)*3", "1"],
    ["=-.004", "0"],
  ])("evaluates %s", (input, result) => expect(calc(input)).toBe(result))

  it.each(["=D1", "=B4", "=A1 + 1", "=SUM(B1:D1)", "=1 / B3", "=AVERAGE(A1:A3)",
    "=2 2", "=SUM(B1:B2", "=fetch('anything')", "=1+unknown", "=1e3", "=2 +", "=SUM(B1:B2)++", "="])
  ("rejects %s without writing", input => expect(() => calc(input)).toThrow())

  it("addresses rows by their sheet position on subsequent pages", () => {
    expect(calculateBudgetFormula("=SUM(B26:B27)", columns, rows, 25)).toBe("30.75")
    expect(() => calculateBudgetFormula("=B1", columns, rows, 25)).toThrow("outside the displayed rows")
  })

  it("uses worksheet addresses after Z", () => expect(budgetColumnAddress(26)).toBe("AA"))
})
